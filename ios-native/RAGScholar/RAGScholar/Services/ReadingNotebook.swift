import Foundation
import FirebaseFirestore
import FirebaseAuth
import PDFKit

struct ReadingSource: Identifiable {
    let id: String
    let name: String
    let mime: String
    let pages: [String]
    var original: Data?
    var fileSize: Int?
    var partCount: Int?
    var slot: String?
    var savedAt: String?
    var firstPage: Int?
    var totalPages: Int?
    var searchSummary: String {
        let first = firstPage ?? 1
        let selected = pages.indices.filter { $0 + 1 >= first }
        let missing = selected.filter { pages[$0].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.map { String($0 + 1) }
        let count = selected.count - missing.count
        if count == 0 { return "These pages have no searchable text. You can still read the original PDF." }
        return "\(count) searchable page" + (count == 1 ? "." : "s.") + (missing.isEmpty ? "" : " Image-only or blank pages: " + missing.joined(separator: ", ") + ".")
    }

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

    static func open(_ data: Data, filename: String, range: ClosedRange<Int>? = nil) throws -> Self {
        guard data.count <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        let kind = (filename as NSString).pathExtension.lowercased()
        let pages: [String], mime: String
        var first: Int?, total: Int?
        if kind == "pdf" {
            guard let pdf = PDFDocument(data: data), !pdf.isLocked else { throw ReadingError.unreadable }
            guard pdf.pageCount >= 1 else { throw ReadingError.unreadable }
            let selection = range ?? 1...pdf.pageCount
            guard selection.lowerBound >= 1, selection.upperBound <= pdf.pageCount, selection.count <= 24,
                  selection.lowerBound <= 60000 else { throw ReadingError.tooManyPages(pdf.pageCount) }
            first = selection.lowerBound; total = pdf.pageCount
            pages = Array(repeating: "", count: selection.lowerBound - 1) + selection.map {
                (pdf.page(at: $0 - 1)?.string ?? "").replacingOccurrences(of: "\u{c}", with: "\n")
            }
            mime = "application/pdf"
        } else {
            guard ["md", "txt"].contains(kind), let raw = String(data: data, encoding: .utf8) else { throw ReadingError.unreadable }
            pages = [raw.replacingOccurrences(of: "\u{c}", with: "\n")]
            mime = kind == "md" ? "text/markdown" : "text/plain"
        }
        let text = pages.joined(separator: "\u{c}")
        guard kind == "pdf" || !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw ReadingError.unreadable }
        guard text.utf8.count <= 60000 else { throw ReadingError.tooLarge }
        return Self(id: UUID().uuidString, name: String(filename.prefix(160)), mime: mime,
                    pages: pages, original: data, firstPage: first, totalPages: total)
    }
}

enum ReadingNotebook {
    static let capacity = 12
    static let partSize = 768 * 1024
    static func slots(for uid: String) -> [DocumentReference] {
        let shelf = Firestore.firestore().collection("readerNotebooks").document(uid).collection("sources")
        return (1...capacity).map { shelf.document(String($0)) }
    }

    static func original(_ source: ReadingSource, owner uid: String) async throws -> Data {
        if let bytes = source.original { return bytes }
        guard let slot = source.slot, let count = source.partCount, (2...6).contains(count),
              let root = slots(for: uid).first(where: { $0.documentID == slot }) else { throw ReadingError.unreadable }
        var bytes = Data()
        for index in 0..<count {
            let row = try await root.collection("parts").document(String(index)).getDocument().data()
            guard row?["sourceKey"] as? String == source.id, let part = row?["bytes"] as? Data else { throw ReadingError.unreadable }
            bytes.append(part)
        }
        guard bytes.count == source.fileSize else { throw ReadingError.unreadable }
        return bytes
    }

    static func load(_ uid: String, withOriginals: Bool = true) async throws -> [ReadingSource] {
        let shelf = Firestore.firestore().collection("readerNotebooks").document(uid).collection("sources")
        let records = try await shelf.limit(to: capacity).getDocuments(source: .server)
        var result: [ReadingSource] = []
        for record in records.documents {
            let d = record.data()
            guard let id = d["sourceKey"] as? String, let name = d["name"] as? String,
                  let mime = d["mime"] as? String, let text = d["text"] as? String else { continue }
            let inline = d["original"] as? Data
            var file = ReadingSource(id: id, name: name, mime: mime, pages: text.components(separatedBy: "\u{c}"),
                original: inline, fileSize: d["size"] as? Int ?? inline?.count, partCount: d["partCount"] as? Int,
                slot: record.documentID, savedAt: (d["savedAt"] as? Timestamp).map { ISO8601DateFormatter().string(from: $0.dateValue()) })
            file.firstPage = d["firstPage"] as? Int; file.totalPages = d["totalPages"] as? Int
            if withOriginals && inline == nil { file.original = try await original(file, owner: uid) }
            result.append(file)
        }
        return result
    }

    static func save(_ source: ReadingSource, owner uid: String) async throws -> String {
        guard let original = source.original, !original.isEmpty, original.count <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        let refs = slots(for: uid)
        let count = (original.count + partSize - 1) / partSize
        let chosen = try await Firestore.firestore().runTransaction { transaction, error -> Any? in
            do {
                let existing = try refs.map { try transaction.getDocument($0) }
                let saved = existing.first { $0.data()?["sourceKey"] as? String == source.id }
                try StudyWorkspace.creditUpload(transaction, uid: uid, savedAt: (saved?.data()?["savedAt"] as? Timestamp)?.dateValue())
                if let saved { return saved.documentID }
                guard let free = existing.first(where: { !$0.exists }) else { throw ReadingError.full }
                var row: [String: Any] = ["sourceKey": source.id, "name": source.name, "mime": source.mime,
                    "text": source.pages.joined(separator: "\u{c}"), "savedAt": FieldValue.serverTimestamp()]
                if let first = source.firstPage, let total = source.totalPages { row["firstPage"] = first; row["totalPages"] = total }
                if count == 1 { row["original"] = original } else {
                    row["partCount"] = count; row["size"] = original.count
                    for index in 0..<count {
                        let start = index * partSize
                        let bytes = original.subdata(in: start..<min(original.count,start+partSize))
                        transaction.setData(["sourceKey":source.id,"bytes":bytes], forDocument:free.reference.collection("parts").document(String(index)))
                    }
                }
                transaction.setData(row, forDocument: free.reference)
                return free.documentID
            } catch let failure { error?.pointee = failure as NSError; return nil }
        }
        guard let slot = chosen as? String else { throw ReadingError.full }
        await StudyCloudAnswers.indexSavedReading(source.id, owner: uid)
        return slot
    }

    static func remove(_ source: ReadingSource, owner uid: String) async throws {
        guard let record = slots(for: uid).first(where: { $0.documentID == source.slot }) else { return }
        _ = try await Firestore.firestore().runTransaction { transaction, error -> Any? in
            do {
                let current = try transaction.getDocument(record).data()
                if current?["sourceKey"] as? String == source.id {
                    try StudyWorkspace.creditUpload(transaction, uid: uid, savedAt: (current?["savedAt"] as? Timestamp)?.dateValue())
                    for i in 0..<(current?["partCount"] as? Int ?? 0) { transaction.deleteDocument(record.collection("parts").document(String(i))) }
                    transaction.deleteDocument(record)
                }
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
                for source in sources {
                    for i in 0..<6 { transaction.deleteDocument(source.collection("parts").document(String(i))) }
                    transaction.deleteDocument(source)
                }
            } catch let failure { error?.pointee = failure as NSError }
            return nil
        }
        try await StudyHistory.removeAll(user.uid)
        try await user.delete()
    }
}
