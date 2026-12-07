import XCTest
import FirebaseAuth
import FirebaseFirestore
import PDFKit
import UIKit
@testable import RAGScholar

@MainActor
final class APIResponseTests: XCTestCase {
    func testThemeCatalogueAndExistingStudyHistory() throws {
        XCTAssertEqual(StudyTheme.catalogue.map(\.id), ["classic", "space", "blossom", "cyberpunk"])
        var wallet = StudyThemeWallet(state: ["classes": [["created_at": "2025-01-01"]]])
        try wallet.select("space")
        XCTAssertEqual(wallet.remaining, 10)
        XCTAssertThrowsError(try wallet.select("cyberpunk"))
        try wallet.select("classic")
        try wallet.select("space")
        XCTAssertEqual(StudyThemeWallet(state: ["themeRewards": wallet.stored]), wallet)
        XCTAssertEqual(wallet.remaining, 10)
    }

    func testThemePurchaseOnBrowserAccount() async throws {
        let env = ProcessInfo.processInfo.environment
        guard LocalDevelopment.enabled, let email = env["RAG_THEME_QA_EMAIL"], let password = env["RAG_THEME_QA_PASSWORD"] else {
            throw XCTSkip("Run with the disposable Firebase emulator account from the web theme test")
        }
        let auth = AuthenticationManager.shared
        try await auth.signIn(email: email, password: password)
        defer { try? auth.signOut() }
        let uid = try XCTUnwrap(auth.user?.uid)
        func saved() async throws -> StudyThemeWallet {
            let ref = Firestore.firestore().collection("studyWorkspaces").document(uid)
            let snap = try await ref.getDocument(source: .server)
            let raw = try XCTUnwrap(snap.data()?["state"] as? String)
            let state = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any])
            return StudyThemeWallet(state: state)
        }
        let browser = try await saved()
        XCTAssertEqual(browser.active, "space")
        XCTAssertEqual(browser.remaining, 25)
        try await StudyWorkspace.selectTheme("blossom", owner: uid)
        try await StudyWorkspace.selectTheme("blossom", owner: uid)
        let phone = try await saved()
        XCTAssertEqual(phone.active, "blossom")
        XCTAssertEqual(phone.remaining, 10)
        XCTAssertEqual(phone.earnedPoints, 35)
    }

    func testOversizedCoursePackExplainsHowToImportAChapter() {
        let renderer = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 100, height: 100))
        let data = renderer.pdfData { context in
            for _ in 0..<25 { context.beginPage() }
        }
        XCTAssertThrowsError(try ReadingSource.open(data, filename: "Course pack.pdf")) { error in
            XCTAssertTrue(error.localizedDescription.contains("25 pages"))
            XCTAssertTrue(error.localizedDescription.contains("Export the chapter"))
        }
    }

    func testCitedPDFOpensTheRightPageAndHighlightsOnlyAnUnambiguousQuote() throws {
        let pages = ["Forecast: three minutes.", "The other station averaged nine minutes.",
                     "At this station the median was nine minutes. Check. Check."]
        let data = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 580, height: 790)).pdfData { context in
            for text in pages {
                context.beginPage()
                (text as NSString).draw(at: CGPoint(x: 30, y: 90), withAttributes: [.font: UIFont.systemFont(ofSize: 14)])
            }
        }
        let document = try XCTUnwrap(PDFDocument(data: data))
        let view = PDFView(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        view.displayMode = .singlePage
        view.document = document
        view.layoutIfNeeded()

        ReadingPDFView.open(page: 3, quote: "median was nine minutes", in: view)
        XCTAssertEqual(view.currentPage, document.page(at: 2))
        let evidence = try XCTUnwrap(view.highlightedSelections?.first)
        XCTAssertEqual(evidence.string, "median was nine minutes")
        XCTAssertEqual(evidence.pages.first, document.page(at: 2))

        ReadingPDFView.open(page: 3, quote: "Check.", in: view)
        XCTAssertTrue(view.highlightedSelections?.isEmpty ?? true)
        XCTAssertEqual(view.currentPage, document.page(at: 2))
        ReadingPDFView.open(page: 2, quote: "three minutes", in: view)
        XCTAssertTrue(view.highlightedSelections?.isEmpty ?? true)
        XCTAssertEqual(view.currentPage, document.page(at: 1))
    }

    func testStudyServicePreservesQuotedEvidenceAndReportsItsBudget() throws {
        let data = Data(#"{"content":"See the flight record. [CITE:1]","citations":[{"id":"1","source":"Flight.pdf","document_id":"report","page":2,"preview":"39.1 seconds"}]}"#.utf8)
        let (answer, sources) = try StudyCloudAnswers.decode(data, status: 200)
        XCTAssertTrue(answer.contains("[CITE:1]"))
        XCTAssertEqual(sources.first?["page"] as? Int, 2)
        XCTAssertEqual(sources.first?["preview"] as? String, "39.1 seconds")
        let limited = Data(#"{"error":"The shared budget has been reached."}"#.utf8)
        XCTAssertThrowsError(try StudyCloudAnswers.decode(limited, status: 429)) {
            XCTAssertEqual($0.localizedDescription, "The shared budget has been reached.")
        }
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

    func testStudyWorkspaceRestoresClassAnswerAndProgress() async throws {
        guard LocalDevelopment.enabled else { throw XCTSkip("Uses isolated Firebase emulators") }
        let account = AuthenticationManager.shared
        let email = "study-\(UUID().uuidString)@example.test"
        let password = UUID().uuidString
        try await account.signUp(email: email, password: password, displayName: "Reader")
        defer { try? account.signOut() }
        let user = try XCTUnwrap(account.user)
        func call(_ path: String, _ method: String, _ body: [String:Any] = [:]) async throws -> [String:Any] {
            let data = try await StudyWorkspace.handle(endpoint:path, method:method, body:JSONSerialization.data(withJSONObject:body))
            return try XCTUnwrap(JSONSerialization.jsonObject(with:data) as? [String:Any])
        }
        let course = try await call("/classes","POST",["name":"Optics","domain_type":"general","description":""])
        let courseID = try XCTUnwrap(course["id"] as? String)
        let text = "The Linden observatory uses a reference exposure of 37 milliseconds. Each camera is checked before sunset."
        let source = ReadingSource(id:UUID().uuidString,name:"Observatory.txt",mime:"text/plain",pages:[text],original:Data(text.utf8))
        _ = try await ReadingNotebook.save(source, owner:user.uid)
        _ = try await call("/documents/\(source.id)/assign-class","POST",["class_id":courseID,"operation":"add"])
        let reply = try await StudyWorkspace.reply(user.uid, data: ["query": "What reference exposure does the Linden observatory use?", "class_id": courseID]) { _, classID, sessionID in
            XCTAssertEqual(classID, courseID)
            XCTAssertNil(sessionID)
            return ("37 milliseconds. [CITE:1]", [["id": "1", "document_id": source.id, "source": source.name, "preview": text]])
        }
        XCTAssertTrue((reply["response"] as? String)?.contains("37") == true)
        XCTAssertEqual((reply["citations"] as? [[String:Any]])?.first?["document_id"] as? String,source.id)
        let chatID = try XCTUnwrap(reply["session_id"] as? String)
        try account.signOut()
        try await account.signIn(email:email,password:password)
        let thread = try await call("/sessions/\(chatID)/messages","GET")
        XCTAssertEqual((thread["messages"] as? [[String:Any]])?.count,2)
        let profile = try await call("/me","GET")
        XCTAssertEqual(profile["total_points"] as? Int,45)
        try await StudyWorkspace.selectTheme("cyberpunk", owner: user.uid)
        try await StudyWorkspace.selectTheme("cyberpunk", owner: user.uid)
        let earnedFile = try await ReadingNotebook.load(user.uid)
        try await ReadingNotebook.remove(try XCTUnwrap(earnedFile.first), owner: user.uid)
        let afterDeletion = try await call("/me","GET")
        XCTAssertEqual(afterDeletion["total_points"] as? Int, 45)
        try await ReadingNotebook.eraseAccount(try XCTUnwrap(account.user),password:password)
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
        let rendered = Message(role: .assistant, content: "See [#1] and [CITE:1].", citations: [citation]).attributedContent
        XCTAssertEqual(String(rendered.characters), "See [1] and [1].")
        XCTAssertEqual(rendered.runs.compactMap { $0.link?.lastPathComponent }, ["1", "1"])
        let userText = Message(role: .user, content: "What does [CITE:1] mean?").attributedContent
        XCTAssertEqual(String(userText.characters), "What does [CITE:1] mean?")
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
        XCTAssertNotNil(Date.studyTimestamp(session.updatedAt))
        XCTAssertEqual(Date.studyTimestamp("2026-12-06T19:44:12.000Z"), Date.studyTimestamp("2026-12-06T19:44:12Z"))
        XCTAssertNotNil(Date.studyTimestamp("2026-12-06T19:44:12Z"))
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
