import XCTest
@testable import RAGScholar

@MainActor
final class APIResponseTests: XCTestCase {
    func testFirstReplySuppliesTheNextQuestionWithItsSessionID() throws {
        let plain = Data(#"{"response":"Hello","session_id":"s1","sources":[]}"#.utf8)
        let first = try APIService.decodeResponse(ChatResponse.self, from: plain)
        XCTAssertEqual(first.response, "Hello")
        XCTAssertNil(first.citations)

        let followUp = ChatRequest(query: "Which page?", sessionId: first.sessionId,
                                   classId: nil, className: nil, domainType: nil,
                                   apiKey: nil, model: nil, temperature: nil, maxTokens: nil)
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
