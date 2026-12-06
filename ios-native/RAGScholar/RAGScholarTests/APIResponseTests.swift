import XCTest
import FirebaseAuth
@testable import RAGScholar

@MainActor
final class APIResponseTests: XCTestCase {
    func testOnDeviceReaderFindsExactPassagesAndAbstains() async throws {
        let model = PassageModelReader.shared
        let flight = try ReadingSource.firstFlight()
        let nasa = try await model.answer("How long did Ingenuity’s first flight last?", pages: flight.pages)
        let duration = try XCTUnwrap(nasa)
        XCTAssertTrue(duration.answer.contains("39.1"), duration.answer)
        XCTAssertTrue(duration.passage.contains(duration.answer))
        let pages = ["Maintenance notes from the previous week.", "The observatory recorded a latency of 37 milliseconds in the relay."]
        let measurement = try await model.answer("What latency did the observatory record?", pages: pages)
        let latency = try XCTUnwrap(measurement)
        XCTAssertEqual(latency.page, 2)
        XCTAssertTrue(latency.answer.contains("37 milliseconds"), latency.answer)
        let unsupported = try await model.answer("Who painted the Mona Lisa?", pages: pages)
        XCTAssertNil(unsupported)
    }

    func testPrivateNotebookRestoresOriginalAndPageBreaks() async throws {
        guard LocalDevelopment.enabled else { throw XCTSkip("Uses isolated Firebase emulators") }
        let auth = AuthenticationManager.shared
        let email = "notebook-\(UUID().uuidString)@example.test"
        let password = UUID().uuidString
        try await auth.signUp(email: email, password: password, displayName: "Reader")
        defer { try? auth.signOut() }
        let uid = try XCTUnwrap(auth.user?.uid)
        let bytes = Data("Test pages to verify private library persistence.".utf8)
        let file = ReadingSource(id: UUID().uuidString, name: "research.txt", mime: "text/plain",
                                 pages: ["page one", "page two"], original: bytes)
        let first = try await ReadingNotebook.save(file, owner: uid)
        let second = try await ReadingNotebook.save(file, owner: uid)
        XCTAssertEqual(first, second)
        try auth.signOut()
        try await auth.signIn(email: email, password: password)
        let files = try await ReadingNotebook.load(uid)
        let restored = try XCTUnwrap(files.first)
        XCTAssertEqual(files.count, 1)
        XCTAssertEqual(restored.original, bytes)
        XCTAssertEqual(restored.pages, file.pages)
        try await ReadingNotebook.remove(restored, owner: uid)
        let afterRemoval = try await ReadingNotebook.load(uid)
        XCTAssertTrue(afterRemoval.isEmpty)
        _ = try await ReadingNotebook.save(file, owner: uid)
        let owner = try XCTUnwrap(auth.user)
        try await ReadingNotebook.eraseAccount(owner, password: password)
        do {
            try await auth.signIn(email: email, password: password)
            XCTFail("The deleted reader could still sign in")
        } catch { XCTAssertNil(Auth.auth().currentUser) }
    }

    func testLocalReaderCanOpenEvidenceAndReturnToTheirChat() async throws {
        guard LocalDevelopment.enabled else { throw XCTSkip("Requires the local demo project") }
        let probe = URLRequest(url: URL(string: "http://127.0.0.1:8000/api/v1/health/ready")!,
                               timeoutInterval: 3)
        guard let (_, response) = try? await URLSession.shared.data(for: probe),
              (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw XCTSkip("Start the local Firebase, API, and model services to run this test")
        }
        let auth = AuthenticationManager.shared
        let api = APIService.shared
        let email = "ios-\(UUID().uuidString)@example.test"
        let password = UUID().uuidString
        try await auth.signUp(email: email, password: password, displayName: "Native reader")
        defer { try? auth.signOut() }
        let source = Data("The Oswin archive has 42 drawers. Each drawer contains an index.".utf8)
        let doc = try await api.uploadDocument(file: source, filename: "Archive notes.txt")
        let reply = try await api.sendMessage(query: "How many drawers does the Oswin archive have?",
                                              sessionId: nil, classId: nil, className: nil, domainType: nil)
        XCTAssertTrue(reply.response.contains("42"))
        let cited = try XCTUnwrap(reply.citations?.first)
        XCTAssertEqual(cited.documentId, doc.id)
        let download = try await api.getDocumentDownloadURL(id: doc.id)
        let url = try XCTUnwrap(URL(string: download.downloadUrl))
        let original = try await api.downloadDocument(from: url)
        XCTAssertEqual(original, source)
        try auth.signOut()
        try await auth.signIn(email: email, password: password)
        let library = try await api.fetchDocuments()
        XCTAssertTrue(library.contains { $0.id == doc.id })
        let saved = try await api.fetchSessionMessages(sessionId: reply.sessionId)
        XCTAssertEqual(saved.messages.last?.citations?.first?.preview, cited.preview)
        try await api.deleteDocument(id: doc.id)
        try await api.deleteSession(id: reply.sessionId)
    }

    func testFirstReplySuppliesTheNextQuestionWithItsSessionID() throws {
        let plain = Data(#"{"response":"Hello","session_id":"s1","sources":[]}"#.utf8)
        let first = try APIService.decodeResponse(ChatResponse.self, from: plain)
        XCTAssertEqual(first.response, "Hello")
        XCTAssertNil(first.citations)

        let followUp = ChatRequest(query: "Which page?", sessionId: first.sessionId,
                                   classId: nil, className: nil, domainType: nil)
        let body = try JSONEncoder().encode(followUp)
        let fields = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? [String: Any])
        XCTAssertEqual(fields["session_id"] as? String, "s1")
    }

    func testCitedReplyPreservesThePassageAndItsPage() throws {
        let data = Data("""
            {"response":"Page four [#1]","session_id":"s1","chat_name":"Reading group",
             "citations":[{"id":"1","source":"Reading.pdf","page":4,
                           "preview":"The library opens in June.","relevance_score":0.7}]}
            """.utf8)
        let reply = try APIService.decodeResponse(ChatResponse.self, from: data)
        let citation = try XCTUnwrap(reply.citations?.first)
        XCTAssertEqual(reply.chatName, "Reading group")
        XCTAssertEqual(citation.source, "Reading.pdf")
        XCTAssertEqual(citation.page, 4)
        XCTAssertEqual(citation.preview, "The library opens in June.")
        XCTAssertEqual(citation.relevanceScore, 0.7)
    }

    func testRowsFromLegacyHistoryHaveDistinctStableIDs() throws {
        let history = Data(#"{"messages":[{"role":"user","content":"Again"},{"role":"user","content":"Again"}]}"#.utf8)
        let messages = try APIService.decodeResponse(SessionMessagesResponse.self, from: history).messages
        let firstPass = messages.map(\.id)
        XCTAssertEqual(firstPass.count, 2)
        XCTAssertEqual(firstPass, messages.map(\.id))
        XCTAssertNotEqual(firstPass[0], firstPass[1])
        let local = Message(role: .user, content: "Again")
        let scrollTarget = local.id
        XCTAssertEqual(local.id, scrollTarget)
    }

    func testSessionDatesAndDocumentMetadataSurviveDecoding() throws {
        let sessionData = Data(#"[{"id":"s1","name":"History","message_count":2,"updated_at":"2025-06-01","class_id":"c1"}]"#.utf8)
        let session = try XCTUnwrap(APIService.decodeResponse([ChatSession].self, from: sessionData).first)
        XCTAssertEqual(session.messageCount, 2)
        XCTAssertEqual(session.updatedAt, "2025-06-01")
        XCTAssertEqual(session.classId, "c1")

        let file = Data(#"{"id":"d1","filename":"Reading.pdf","file_type":"pdf","file_size":135,"assigned_classes":["c1"]}"#.utf8)
        let document = try APIService.decodeResponse(Document.self, from: file)
        XCTAssertEqual(document.fileType, "pdf")
        XCTAssertEqual(document.fileSize, 135)
        XCTAssertEqual(document.assignedClasses, ["c1"])
    }

    func testClassesAndNestedUserProfilesStillDecode() throws {
        let classData = Data(#"{"id":"c1","name":"Reading","domain_type":"computer_science","created_at":"2025-06-01"}"#.utf8)
        let course = try APIService.decodeResponse(UserClass.self, from: classData)
        XCTAssertEqual(course.domainType, .computerScience)
        XCTAssertEqual(course.createdAt, "2025-06-01")

        let userData = Data("""
            {"id":"u1","email":"student@example.org","is_active":true,"total_points":3,
             "stats":{"documents_uploaded":2,"total_chats":1},
             "profile":{"research_interests":["history"],"preferred_domains":["science"]}}
            """.utf8)
        let user = try APIService.decodeResponse(UserProfile.self, from: userData)
        XCTAssertEqual(user.isActive, true)
        XCTAssertEqual(user.totalPoints, 3)
        XCTAssertEqual(user.stats?.documentsUploaded, 2)
        XCTAssertEqual(user.stats?.totalChats, 1)
        XCTAssertEqual(user.profile?.researchInterests, ["history"])
        XCTAssertEqual(user.profile?.preferredDomains, ["science"])
    }
}
