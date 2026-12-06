import Foundation
import FirebaseFirestore
import FirebaseAuth
import PDFKit

struct ReadingSource: Identifiable {
    let id: String
    let name: String
    let mime: String
    let pages: [String]
    let original: Data?
    var slot: String?
    var savedAt: String?

    static func firstFlight() throws -> Self {
        guard let url = Bundle.main.url(forResource: "ingenuity-flight-note", withExtension: "md") else { throw ReadingError.resources }
        let paragraphs = try String(contentsOf: url, encoding: .utf8).components(separatedBy: "\n\n")
        return Self(id: "ingenuity-flight-note", name: "Ingenuity’s first flight", mime: "text/markdown",
                    pages: [paragraphs.dropFirst().prefix(2).joined(separator: "\n\n")], original: nil)
    }

    static func open(_ url: URL) throws -> Self {
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
        guard size <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        let data = try Data(contentsOf: url)
        return try open(data, filename: url.lastPathComponent)
    }

    static func open(_ data: Data, filename: String) throws -> Self {
        guard data.count <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        let kind = (filename as NSString).pathExtension.lowercased()
        let pages: [String], mime: String
        if kind == "pdf" {
            guard let pdf = PDFDocument(data: data), !pdf.isLocked else { throw ReadingError.unreadable }
            guard pdf.pageCount <= 24 else { throw ReadingError.tooLarge }
            pages = (0..<pdf.pageCount).map { pdf.page(at: $0)?.string ?? "" }
            mime = "application/pdf"
        } else {
            guard ["md", "txt"].contains(kind), let raw = String(data: data, encoding: .utf8) else { throw ReadingError.unreadable }
            pages = [raw.replacingOccurrences(of: "\u{c}", with: "\n")]
            mime = kind == "md" ? "text/markdown" : "text/plain"
        }
        let text = pages.joined(separator: "\u{c}")
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw ReadingError.unreadable }
        guard text.utf8.count <= 60000 else { throw ReadingError.tooLarge }
        return Self(id: UUID().uuidString, name: String(filename.prefix(160)), mime: mime,
                    pages: pages, original: data)
    }
}

enum ReadingNotebook {
    static func slots(for uid: String) -> [DocumentReference] {
        let shelf = Firestore.firestore().collection("readerNotebooks").document(uid).collection("sources")
        return ["1","2","3"].map { shelf.document($0) }
    }

    static func load(_ uid: String) async throws -> [ReadingSource] {
        var result: [ReadingSource] = []
        for record in slots(for: uid) {
            let snapshot = try await record.getDocument(source: .server)
            guard let d = snapshot.data(), let id = d["sourceKey"] as? String,
                  let name = d["name"] as? String, let mime = d["mime"] as? String,
                  let text = d["text"] as? String, let original = d["original"] as? Data else { continue }
            result.append(ReadingSource(id: id, name: name, mime: mime, pages: text.components(separatedBy: "\u{c}"),
                                        original: original, slot: record.documentID, savedAt: (d["savedAt"] as? Timestamp).map { ISO8601DateFormatter().string(from: $0.dateValue()) }))
        }
        return result
    }

    static func save(_ source: ReadingSource, owner uid: String) async throws -> String {
        guard let original = source.original, original.count <= 768 * 1024 else {
            throw NSError(domain: "ReadingNotebook", code: 1, userInfo: [NSLocalizedDescriptionKey: "For cloud storage, choose a file of 768 KiB or less."])
        }
        let refs = slots(for: uid)
        let chosen = try await Firestore.firestore().runTransaction { transaction, error -> Any? in
            do {
                let rows = try refs.map { try transaction.getDocument($0) }
                if let existing = rows.first(where: { $0.data()?["sourceKey"] as? String == source.id }) { return existing.documentID }
                guard let free = rows.first(where: { !$0.exists }) else { throw ReadingError.full }
                transaction.setData(["name": source.name, "sourceKey": source.id, "mime": source.mime,
                                     "text": source.pages.joined(separator: "\u{c}"), "original": original,
                                     "savedAt": FieldValue.serverTimestamp()], forDocument: free.reference)
                return free.documentID
            } catch let failure { error?.pointee = failure as NSError; return nil }
        }
        guard let slot = chosen as? String else { throw ReadingError.full }
        return slot
    }

    static func remove(_ source: ReadingSource, owner uid: String) async throws {
        guard let record = slots(for: uid).first(where: { $0.documentID == source.slot }) else { return }
        _ = try await Firestore.firestore().runTransaction { transaction, error -> Any? in
            do {
                let current = try transaction.getDocument(record)
                if current.data()?["sourceKey"] as? String == source.id { transaction.deleteDocument(record) }
            } catch let failure { error?.pointee = failure as NSError }
            return nil
        }
    }

    static func eraseAccount(_ user: User, password: String) async throws {
        guard let email = user.email else { throw ReadingError.signInAgain }
        let credential = EmailAuthProvider.credential(withEmail: email, password: password)
        _ = try await user.reauthenticate(with: credential)
        _ = try await user.getIDToken(forcingRefresh: true)
        let database = Firestore.firestore()
        let request = database.collection("readerErasures").document(user.uid)
        let sources = slots(for: user.uid)
        _ = try await database.runTransaction { transaction, error -> Any? in
            do {
                if try !transaction.getDocument(request).exists {
                    transaction.setData(["requestedAt": FieldValue.serverTimestamp()], forDocument: request)
                }
                transaction.deleteDocument(database.collection("studyWorkspaces").document(user.uid))
                for source in sources { transaction.deleteDocument(source) }
            } catch let failure { error?.pointee = failure as NSError }
            return nil
        }
        try await user.delete()
    }
}
