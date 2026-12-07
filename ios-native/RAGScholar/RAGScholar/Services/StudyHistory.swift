import FirebaseFirestore
import Foundation

enum StudyHistory {
    typealias Row = [String: Any]
    private static func threads(_ uid: String) -> CollectionReference {
        Firestore.firestore().collection("studyWorkspaces").document(uid).collection("threads")
    }
    static func summaries(_ uid: String, legacy: [Row]) async throws -> [Row] {
        var combined: [String: Row] = [:]
        for var chat in legacy {
            guard let id = chat["id"] as? String else { continue }
            let messages = chat.removeValue(forKey: "messages") as? [Row] ?? []
            chat["message_count"] = messages.count
            chat["preview"] = messages.last(where: { $0["role"] as? String == "user" })?["content"]
            combined[id] = chat
        }
        let base = threads(uid).order(by: "created").limit(to: 80)
        var cursor: DocumentSnapshot?
        repeat {
            let batch = try await (cursor.map { base.start(afterDocument: $0) } ?? base).getDocuments(source: .server)
            for doc in batch.documents {
                let d = doc.data(), old = combined[doc.documentID]
                guard d["deleting"] == nil, let count = d["count"] as? Int, count > 0 else { continue }
                let course = d["course"] as? String ?? "", updated = d["updated"] as? String ?? ""
                let newerLegacy = (old?["updated_at"] as? String ?? "") > updated
                var row: Row = ["id": doc.documentID, "name": d["name"] ?? "", "created_at": d["created"] ?? "",
                    "class_id": course.isEmpty ? NSNull() as Any : course, "updated_at": newerLegacy ? old?["updated_at"] ?? updated : updated,
                    "message_count": 2 * count + (old?["message_count"] as? Int ?? 0)]
                row["preview"] = newerLegacy ? old?["preview"] : d["preview"]
                combined[doc.documentID] = row
            }
            cursor = batch.count == 80 ? batch.documents.last : nil
        } while cursor != nil
        return combined.values.sorted { ($0["updated_at"] as? String ?? "") > ($1["updated_at"] as? String ?? "") }
    }
    static func page(_ uid: String, id: String, before: Int?, legacy: [Row]) async throws -> Row {
        let q = threads(uid).document(id).collection("turns").order(by: "ordinal", descending: true).limit(to: 21)
        let batch = try await (before.map { q.start(after: [$0]) } ?? q).getDocuments(source: .server)
        var rows: [Row] = []
        for doc in batch.documents.prefix(20).reversed() {
            let row = doc.data()
            guard let json = row["answer"] as? String, let answer = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? Row else { continue }
            rows.append(["role": "user", "content": row["question"] ?? "", "timestamp": row["started"] ?? ""])
            rows.append(["role": "assistant", "content": answer["content"] ?? "", "citations": answer["citations"] ?? [], "timestamp": row["finished"] ?? ""])
        }
        if batch.count == 21 { return ["messages": rows, "before": batch.documents[19].data()["ordinal"] ?? 0] }
        return ["messages": (legacy + rows).sorted { ($0["timestamp"] as? String ?? "") < ($1["timestamp"] as? String ?? "") }]
    }
    static func rename(_ uid: String, id: String, name: String) async throws {
        let ref = threads(uid).document(id)
        if try await ref.getDocument(source: .server).exists { try await ref.updateData(["name": String(name.prefix(100))]) }
    }
    static func remove(_ uid: String, id: String, erasing: Bool = false) async throws {
        let ref = threads(uid).document(id)
        if !erasing, try await ref.getDocument(source: .server).exists { try await ref.updateData(["deleting": "yes"]) }
        while true {
            let page = try await ref.collection("turns").limit(to: 80).getDocuments(source: .server)
            let batch = Firestore.firestore().batch()
            for item in page.documents { batch.deleteDocument(item.reference) }
            if page.count < 80 { batch.deleteDocument(ref) }
            try await batch.commit()
            if page.count < 80 { return }
        }
    }
    static func removeAll(_ uid: String, course: String? = nil) async throws {
        let base = threads(uid).order(by: "created").limit(to: 80)
        var cursor: DocumentSnapshot?
        repeat {
            let page = try await (cursor.map { base.start(afterDocument: $0) } ?? base).getDocuments(source: .server)
            for doc in page.documents where course == nil || doc.data()["course"] as? String == course {
                try await remove(uid, id: doc.documentID, erasing: course == nil)
            }
            cursor = page.count == 80 ? page.documents.last : nil
        } while cursor != nil
    }
}
