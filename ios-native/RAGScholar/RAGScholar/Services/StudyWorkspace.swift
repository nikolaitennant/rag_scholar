import FirebaseAuth
import FirebaseFirestore
import Foundation
import FoundationModels

/// Free-hosting transport for the original classes, chat, progress and documents screens.
/// The web client uses the same versioned record. Transactions preserve concurrent edits.
enum StudyWorkspace {
    typealias Row = [String: Any]
    private static let blank: Row = [
        "classes": [Row](), "sessions": [Row](), "profile": Row(), "settings": Row(),
    ]
    private static func error(_ message: String) -> NSError {
        NSError(domain: "StudyWorkspace", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
    private static func owner() throws -> String {
        guard let id = Auth.auth().currentUser?.uid else { throw ReadingError.signInAgain }
        return id
    }
    private static func reference(_ uid: String) -> DocumentReference {
        Firestore.firestore().collection("studyWorkspaces").document(uid)
    }
    private static func unpack(_ snapshot: DocumentSnapshot) throws -> Row {
        guard snapshot.exists else { return blank }
        guard snapshot.data()?["version"] as? Int == 1,
            let raw = snapshot.data()?["state"] as? String,
            let state = try JSONSerialization.jsonObject(with: Data(raw.utf8)) as? Row
        else {
            throw error("The saved workspace could not be read.")
        }
        return state
    }
    private static func read(_ uid: String) async throws -> Row {
        try unpack(await reference(uid).getDocument(source: .server))
    }
    private static func change(_ uid: String, _ update: @escaping (inout Row) throws -> Void) async throws {
        let ref = reference(uid)
        _ = try await Firestore.firestore().runTransaction { transaction, failure -> Any? in
            do {
                var state = try unpack(transaction.getDocument(ref))
                try update(&state)
                let data = try JSONSerialization.data(withJSONObject: state)
                guard data.count <= 480 * 1024 else {
                    throw error("Your saved chat history is full. Remove an older chat to make room.")
                }
                transaction.setData(
                    ["version": 1, "state": String(decoding: data, as: UTF8.self)], forDocument: ref)
            } catch { failure?.pointee = error as NSError }
            return nil
        }
    }
    private static func now() -> String { ISO8601DateFormatter().string(from: Date()) }
    private static func docs(_ files: [ReadingSource], _ state: Row) -> [Row] {
        let courses = state["classes"] as? [Row] ?? []
        return files.map { file -> Row in
            let classes = courses.filter { ($0["documents"] as? [String])?.contains(file.id) == true }
            var row: Row = [
                "id": file.id, "filename": file.name,
                "file_type": (file.name as NSString).pathExtension.lowercased(),
                "chunks": file.pages.count, "collection": "database", "file_size": file.fileSize ?? file.original?.count ?? 0,
                "assigned_classes": classes.compactMap { $0["id"] as? String },
            ]
            row["upload_date"] = file.savedAt
            return row
        }
    }
    static func upload(_ data: Data, filename: String) async throws -> Document {
        let uid = try owner()
        let file = try ReadingSource.open(data, filename: filename)
        _ = try await ReadingNotebook.save(file, owner: uid)
        let row = docs([file], try await read(uid))[0]
        return try JSONDecoder().decode(Document.self, from: JSONSerialization.data(withJSONObject: row))
    }
    static func original(_ id: String) async throws -> Data {
        let files = try await ReadingNotebook.load(owner(), withOriginals: false)
        guard let file = files.first(where: { $0.id == id }) else {
            throw error("The original file is no longer in your library.")
        }
        return try await ReadingNotebook.original(file, owner: owner())
    }
    private static func course(_ uid: String, id: String?, method: String, data: Row) async throws -> Any {
        if method == "GET" { return try await read(uid)["classes"] as? [Row] ?? [] }
        let newID = id ?? UUID().uuidString
        var edited = data
        if method != "DELETE" {
            let name = (data["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !name.isEmpty else { throw error("Give this class a name.") }
            edited["name"] = String(name.prefix(100))
        }
        let fields = edited
        try await change(uid) { state in
            var rows = state["classes"] as? [Row] ?? []
            if method == "DELETE" {
                rows.removeAll { $0["id"] as? String == newID }
                state["sessions"] = (state["sessions"] as? [Row] ?? []).filter {
                    $0["class_id"] as? String != newID
                }
            } else if method == "POST" {
                rows.append(
                    fields.merging(["id": newID, "created_at": now(), "documents": [String]()]) { _, new in
                        new
                    })
            } else {
                guard let i = rows.firstIndex(where: { $0["id"] as? String == newID }) else {
                    throw error("This class was removed.")
                }
                rows[i].merge(fields) { _, new in new }
            }
            state["classes"] = rows
        }
        if method == "POST" {
            return fields.merging(["id": newID, "created_at": now(), "documents": [String]()]) { _, new in new
            }
        }
        return Row()
    }
    private static func document(_ uid: String, parts: [String], method: String, data: Row) async throws
        -> Any
    {
        let files = try await ReadingNotebook.load(uid, withOriginals: false)
        if parts.count == 1 { return docs(files, try await read(uid)) }
        let id = parts[1]
        guard let file = files.first(where: { $0.id == id }) else {
            throw error("This document is no longer in your library.")
        }
        switch parts.last {
        case "assign-class":
            try await change(uid) { state in
                var rows = state["classes"] as? [Row] ?? []
                guard let i = rows.firstIndex(where: { $0["id"] as? String == data["class_id"] as? String })
                else { throw error("This class was removed.") }
                var ids = (rows[i]["documents"] as? [String] ?? []).filter { $0 != id }
                if data["operation"] as? String == "add" { ids.append(id) }
                rows[i]["documents"] = ids
                state["classes"] = rows
            }
        case "summary":
            // An explicitly labelled excerpt remains traceable to the document.
            return [
                "document_id": id, "filename": file.name,
                "summary": "Opening passage\n\n"
                    + String((file.pages.first(where: { !$0.isEmpty }) ?? "").prefix(1300)),
                "chunks_analyzed": 1, "file_type": (file.name as NSString).pathExtension,
            ]
        default:
            if method == "DELETE" {
                try await ReadingNotebook.remove(file, owner: uid)
                try await change(uid) { state in
                    var courses = state["classes"] as? [Row] ?? []
                    for i in courses.indices {
                        courses[i]["documents"] = (courses[i]["documents"] as? [String] ?? []).filter {
                            $0 != id
                        }
                    }
                    state["classes"] = courses
                }
            } else if method == "PUT", let name = data["filename"] as? String, let slot = file.slot,
                let index = Int(slot), (1...ReadingNotebook.capacity).contains(index),
                !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            {
                let ref = ReadingNotebook.slots(for: uid)[index - 1]
                _ = try await Firestore.firestore().runTransaction { tx, failure -> Any? in
                    do {
                        guard try tx.getDocument(ref).data()?["sourceKey"] as? String == id else {
                            throw error("Document was removed.")
                        }
                        tx.updateData(["name": String(name.prefix(180))], forDocument: ref)
                    } catch { failure?.pointee = error as NSError }
                    return nil
                }
                return docs([file], try await read(uid))[0].merging(["filename": String(name.prefix(180))]) {
                    _, new in new
                }
            } else {
                throw error("This document action is unavailable.")
            }
        }
        return Row()
    }
    private static func sessions(_ uid: String, parts: [String], method: String, data: Row) async throws
        -> Any
    {
        if method == "GET" {
            let rows = try await read(uid)["sessions"] as? [Row] ?? []
            if parts.count > 1 {
                return [
                    "messages": rows.first { $0["id"] as? String == parts[1] }?["messages"] as? [Row] ?? []
                ]
            }
            return rows.map { chat in
                var result = chat
                let messages = result.removeValue(forKey: "messages") as? [Row] ?? []
                result["message_count"] = messages.count
                result["preview"] = messages.last(where: { $0["role"] as? String == "user" })?["content"]
                return result
            }.sorted { ($0["updated_at"] as? String ?? "") > ($1["updated_at"] as? String ?? "") }
        }
        guard parts.count == 2 else { throw error("Choose a chat.") }
        try await change(uid) { state in
            var rows = state["sessions"] as? [Row] ?? []
            if method == "DELETE" {
                rows.removeAll { $0["id"] as? String == parts[1] }
            } else if let i = rows.firstIndex(where: { $0["id"] as? String == parts[1] }),
                let name = data["name"] as? String, !name.isEmpty
            {
                rows[i]["name"] = String(name.prefix(100))
            }
            state["sessions"] = rows
        }
        return Row()
    }
    private static func reply(_ uid: String, data: Row) async throws -> Row {
        let state = try await read(uid)
        let id = data["session_id"] as? String ?? UUID().uuidString
        let classID = data["class_id"] as? String
        let classes = state["classes"] as? [Row] ?? []
        let course = classes.first { $0["id"] as? String == classID }
        if classID != nil && course == nil { throw error("This class was removed.") }
        let files = try await ReadingNotebook.load(uid, withOriginals: false).filter { file in
            classID == nil || (course?["documents"] as? [String])?.contains(file.id) == true
        }
        let old = (state["sessions"] as? [Row])?.first { $0["id"] as? String == id }
        if old != nil && (old?["class_id"] as? String) != classID {
            throw error("Start a new chat in this class.")
        }
        let question = (data["query"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty else {
            throw error("Enter a question.")
        }
        guard question.utf16.count <= 640 else { throw error("Keep each question to 640 characters or fewer.") }
        let pages = files.flatMap { file in file.pages.enumerated().map { (file, $0.offset + 1, $0.element) }
        }
        let modelQuestion = PassageModelReader.followUp(question, previous: old?["query"] as? String)
        let compare = files.count > 1 && StudyCloudAnswers.isComparison(modelQuestion)
        var citations = [Row]()
        var content = "I couldn’t verify an answer in the documents for this chat."
        if StudyCloudAnswers.enabled(uid) {
            let reply = try await StudyCloudAnswers.answer(modelQuestion, files: files)
            content = reply.text
            citations = reply.citations
        } else if pages.isEmpty {
            guard #available(iOS 26.0, *), SystemLanguageModel.default.availability == .available else {
                throw error(
                    "General study chat needs Apple Intelligence on this device. Add a document to ask a source-backed question."
                )
            }
            let recent = (old?["messages"] as? [Row] ?? []).suffix(4).map { turn in
                (turn["role"] as? String ?? "") + ": "
                    + String((turn["content"] as? String ?? "").prefix(500))
            }.joined(separator: "\n")
            let session = LanguageModelSession(
                instructions:
                    "You are a study partner. Answer briefly and accurately. You have no documents for this question. Do not invent citations or claim to have consulted sources."
            )
            let prompt = recent.isEmpty ? question : recent + "\nStudent: " + question
            let reply = try await session.respond(
                to: prompt, options: GenerationOptions(maximumResponseTokens: 350))
            content = "General study chat · on-device\n\n" + String(reply.content.prefix(3500))
        } else {
            let groups = compare ? files.map { file in pages.filter { $0.0.id == file.id } } : [pages]
            var lines = [String]()
            for group in groups {
                guard let found = try await PassageModelReader.shared.answer(modelQuestion, pages:group.map { $0.2 }),
                      group.indices.contains(found.page - 1) else { continue }
                let (file, page, _) = group[found.page - 1]
                let number = citations.count + 1
                citations.append(StudyCloudAnswers.citation(file, page:page, quote:found.passage, number:number))
                lines.append((compare ? file.name + " — " : "") + found.answer + " [CITE:\(number)]")
            }
            if !lines.isEmpty {
                if compare { StudyCloudAnswers.noteMissing(files, citations:citations, lines:&lines) }
                content = lines.joined(separator:"\n\n")
            }
        }
        let now = now()
        let title = old?["name"] as? String ?? String(question.prefix(75))
        let messages: [Row] = [
            ["role": "user", "content": question, "timestamp": now],
            ["role": "assistant", "content": content, "timestamp": now, "citations": citations],
        ]
        try await change(uid) { current in
            var rows = current["sessions"] as? [Row] ?? []
            if let classID,
                !(current["classes"] as? [Row] ?? []).contains(where: { $0["id"] as? String == classID })
            {
                throw error("This class was removed.")
            }
            var row =
                rows.first { $0["id"] as? String == id } ?? [
                    "id": id, "name": title, "created_at": now, "class_id": classID as Any? ?? NSNull(),
                ]
            let previous = row["messages"] as? [Row] ?? []
            if (old != nil && rows.allSatisfy({ $0["id"] as? String != id }))
                || previous.count != (old?["messages"] as? [Row] ?? []).count
            {
                throw error("The conversation changed. Reopen it before asking again.")
            }
            row["messages"] = previous + messages
            row["updated_at"] = now
            row["query"] = modelQuestion
            rows.removeAll { $0["id"] as? String == id }
            rows.append(row)
            current["sessions"] = rows
        }
        return ["response": content, "session_id": id, "chat_name": title, "citations": citations]
    }
    static func handle(endpoint: String, method: String, body: Data?) async throws -> Data {
        let uid = try owner()
        let parts = endpoint.split(separator: "/").map(String.init)
        let payload = try body.flatMap { try JSONSerialization.jsonObject(with: $0) as? Row } ?? [:]
        let result: Any
        switch parts.first {
        case "classes":
            result = try await course(uid, id: parts.dropFirst().first, method: method, data: payload)
        case "documents": result = try await document(uid, parts: parts, method: method, data: payload)
        case "sessions": result = try await sessions(uid, parts: parts, method: method, data: payload)
        case "chat": result = try await reply(uid, data: payload)
        case "health": result = ["status": "ok"]
        case "me":
            let state = try await read(uid)
            let files = try await ReadingNotebook.load(uid, withOriginals: false)
            let sessions = state["sessions"] as? [Row] ?? []
            let classes = state["classes"] as? [Row] ?? []
            let milestones: [(String, String, String, Int, [String])] = [
                (
                    "first_chat", "First Steps", "Start your first chat", 10,
                    sessions.compactMap { $0["created_at"] as? String }
                ),
                (
                    "upload_document", "Knowledge Seeker", "Add your first document", 15,
                    files.compactMap(\.savedAt)
                ),
                (
                    "create_class", "Organization Master", "Create your first class", 20,
                    classes.compactMap { $0["created_at"] as? String }
                ),
            ]
            let achievements: [Row] = milestones.map { type, name, description, value, dates in
                [
                    "type": type, "name": name, "description": description, "points": value, "target": 1,
                    "progress": dates.count, "unlocked_at": dates.min() as Any? ?? NSNull(),
                ]
            }
            let points = milestones.reduce(0) { $0 + ($1.4.isEmpty ? 0 : $1.3) }
            let questions = sessions.flatMap { $0["messages"] as? [Row] ?? [] }.filter {
                $0["role"] as? String == "user"
            }.count
            result = [
                "id": uid, "name": Auth.auth().currentUser?.displayName ?? "",
                "email": Auth.auth().currentUser?.email ?? "",
                "profile": state["profile"] as? Row ?? [:], "is_active": true, "total_points": points,
                "achievements": achievements,
                "stats": [
                    "total_points": points, "total_chats": sessions.count, "documents_uploaded": files.count,
                    "messages_sent": questions,
                ],
            ]
        case "api-settings" where method == "GET":
            result = (try await read(uid)["settings"] as? Row ?? [:]).merging([
                "local_model": true, "has_api_key": false,
            ]) { _, new in new }
        case "api-settings", "profile":
            let key = parts[0] == "profile" ? "profile" : "settings"
            let fields = payload.filter {
                key == "settings"
                    ? $0.key == "timezone"
                    : ["bio", "research_interests", "preferred_domains", "profile_image"].contains($0.key)
            }
            try await change(uid) { state in
                state[key] = (state[key] as? Row ?? [:]).merging(fields) { _, new in new }
            }
            result = Row()
        default: throw error("This workspace action is unavailable.")
        }
        return try JSONSerialization.data(withJSONObject: result)
    }
}
