import XCTest
import FirebaseAuth
import FirebaseFirestore
import PDFKit
import UIKit
import SwiftUI
@testable import RAGScholar

@MainActor
final class APIResponseTests: XCTestCase {
    func testClassArtworkHonoursTheSavedSubjectAndOlderGeneralCourses() {
        var course = UserClass(id: "1", name: "Applied Statistics", domainType: .general, createdAt: nil, updatedAt: nil)
        XCTAssertEqual(course.artwork, .statistics)
        course.name = "FILM 201"
        XCTAssertEqual(course.artwork, .film)
        course.domainType = .history
        XCTAssertEqual(course.artwork, .history)
        XCTAssertEqual(CourseArtwork.forTitle("STAT101"), .statistics)
        XCTAssertNil(CourseArtwork.forTitle("Careful filmography research"))
        course.kind = "project"
        XCTAssertEqual(course.symbol, "folder")
        for room in CourseArtwork.allCases {
            XCTAssertNotNil(UIImage(named: "Course-" + room.rawValue), room.rawValue)
        }
    }

    func testClassGestureKeepsScrollingAndChatBackAvailable() {
        func swipe(_ direction: LayoutDirection = .leftToRight, chat: Bool = false, drawer: Bool = false) -> WorkspaceSwipe {
            WorkspaceSwipe(drawerOpen: drawer, inChat: chat, canOpenChat: true, direction: direction,
                          width: 390, dragDrawer: { _ in }, finish: { _ in })
        }
        let right = CGPoint(x: 250, y: 10), left = CGPoint(x: -250, y: 10)
        XCTAssertEqual(swipe().intent(startX: 160, velocity: right), .openClasses)
        XCTAssertEqual(swipe().intent(startX: 160, velocity: left), .enterChat)
        XCTAssertNil(swipe().intent(startX: 25, velocity: CGPoint(x: 90, y: 160)))
        XCTAssertEqual(swipe(chat: true).intent(startX: 95, velocity: right), .openClasses)
        XCTAssertEqual(swipe(chat: true).intent(startX: 190, velocity: right), .goHome)
        XCTAssertEqual(swipe(drawer: true).intent(startX: 250, velocity: left), .closeClasses)
        XCTAssertEqual(swipe(.rightToLeft, chat: true).intent(startX: 350, velocity: left), .openClasses)
        XCTAssertEqual(swipe(.rightToLeft, chat: true).intent(startX: 120, velocity: left), .goHome)
    }

    @MainActor
    func testClassDraftsSurviveRelaunchAndStayPrivateToEachReader() throws {
        let suite = "class-navigation-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let manager = ChatManager(defaults: defaults)
        manager.selectAccount("one")
        manager.newChat(in: "film")
        manager.setDraft("What is a J-cut?", in: manager.active)
        manager.newChat(in: "stats")
        manager.setDraft("What is the denominator?", in: manager.active)
        manager.showClass("film")
        XCTAssertEqual(manager.active.draft, "What is a J-cut?")
        let restored = ChatManager(defaults: defaults)
        restored.selectAccount("two")
        restored.showClass("film")
        XCTAssertEqual(restored.active.draft, "")
        restored.selectAccount("one")
        restored.showClass("stats")
        XCTAssertEqual(restored.active.draft, "What is the denominator?")
        restored.forgetClass("stats")
        let reopened = ChatManager(defaults: defaults)
        reopened.selectAccount("one")
        reopened.showClass("stats")
        XCTAssertTrue(reopened.active.draft.isEmpty)
        reopened.showClass("film")
        XCTAssertEqual(reopened.active.draft, "What is a J-cut?")
    }

    @MainActor
    func testReplyArrivingAfterClassSwitchKeepsItsOriginalThread() async throws {
        let suite = "pending-class-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        var delayed: CheckedContinuation<ChatResponse, Error>?
        let sent = expectation(description: "Class question submitted")
        let manager = ChatManager(defaults: defaults) { request in
            XCTAssertEqual(request.classId, "film")
            XCTAssertNil(request.sessionId)
            return try await withCheckedThrowingContinuation { delayed = $0; sent.fulfill() }
        }
        manager.selectAccount("isolated-reader")
        manager.newChat(in: "film")
        let film = manager.active
        manager.setDraft("What is a J-cut?", in: film)
        let course = UserClass(id: "film", name: "Film Editing", domainType: .general,
                               description: nil, documents: [], createdAt: nil, updatedAt: nil)
        let delivery = Task { await manager.send(in: film, course: course) }
        await fulfillment(of: [sent], timeout: 3)
        manager.setDraft("What about an L-cut?", in: film)
        manager.newChat(in: "stats")
        let stats = manager.active
        delayed?.resume(returning: ChatResponse(response: "The sound leads.", sessionId: "film-turn", chatName: nil, citations: nil))
        await delivery.value
        XCTAssertTrue(manager.active === stats)
        XCTAssertTrue(stats.messages.isEmpty)
        manager.showClass("film")
        XCTAssertTrue(manager.active === film)
        XCTAssertEqual(film.sessionID, "film-turn")
        XCTAssertEqual(film.messages.last?.content, "The sound leads.")
        let restarted = ChatManager(defaults: defaults)
        restarted.selectAccount("isolated-reader")
        restarted.showClass("film")
        XCTAssertEqual(restarted.active.sessionID, "film-turn")
        XCTAssertEqual(restarted.active.draft, "What about an L-cut?")
        restarted.newChat(in: "film")
        XCTAssertEqual(restarted.active.draft, "")
    }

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

    func testDisplayPreferenceMigratesAndArtworkIsBundled() throws {
        let suite = "appearance-test-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertEqual(ThemeManager(defaults: defaults).appearance, .system)
        defaults.set(true, forKey: "isDarkMode")
        XCTAssertEqual(ThemeManager(defaults: defaults).appearance, .dark)
        defaults.set(false, forKey: "isDarkMode")
        let manager = ThemeManager(defaults: defaults)
        XCTAssertEqual(manager.appearance, .light)
        manager.appearance = .system
        XCTAssertEqual(ThemeManager(defaults: defaults).appearance, .system)
        for theme in StudyTheme.catalogue {
            XCTAssertNotNil(UIImage(named: "Theme-" + theme.id), theme.name)
        }
        let artIDs = CourseArtwork.allCases.map(\.rawValue) + StudyTheme.catalogue.map(\.id)
        XCTAssertEqual(Set(StudyArtworkSource.catalogue.map(\.id)), Set(artIDs))
        XCTAssertTrue(StudyArtworkSource.catalogue.allSatisfy { $0.url.scheme == "https" && !$0.credit.isEmpty })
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

    func testCoursePackRetainsOriginalPageNumbersAndReportsScans() throws {
        let data = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 220, height: 320)).pdfData { context in
            for number in 1...42 {
                context.beginPage()
                if number == 31 { ("Referenced on page 31" as NSString).draw(at: CGPoint(x: 12,y: 25), withAttributes: nil) }
            }
        }
        XCTAssertThrowsError(try ReadingSource.open(data, filename: "Course pack.pdf"))
        let chapter = try ReadingSource.open(data, filename: "Course pack.pdf", range: 30...32)
        XCTAssertEqual(chapter.firstPage, 30); XCTAssertEqual(chapter.totalPages, 42)
        XCTAssertEqual(chapter.pages.count, 32); XCTAssertTrue(chapter.pages[30].contains("page 31"))
        XCTAssertTrue(chapter.searchSummary.contains("1 searchable page"))
        XCTAssertTrue(chapter.searchSummary.contains("30, 32"))
        let scan = try ReadingSource.open(data, filename: "Course pack.pdf", range: 32...32)
        XCTAssertEqual(scan.original, data); XCTAssertTrue(scan.searchSummary.contains("no searchable text"))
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

    func testCitationQueuedBeforeSheetLayoutOpensOnceAndPreservesScrolling() throws {
        let data = UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 560, height: 840)).pdfData { pdf in
            for text in ["First reading", "Cited passage", "Another example"] {
                pdf.beginPage()
                (text as NSString).draw(at: CGPoint(x: 32, y: 80), withAttributes: nil)
            }
        }
        let document = try XCTUnwrap(PDFDocument(data: data))
        let view = ReadingPDFView.CitedPageView(frame: .zero)
        view.document = document
        view.autoScales = true
        view.target = .init(page: 2, quote: "Cited passage")
        view.layoutIfNeeded()

        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 740)
        window.rootViewController = UIViewController()
        window.isHidden = false
        defer { window.isHidden = true }
        window.rootViewController?.view.addSubview(view)
        view.frame = window.bounds
        XCTAssertIdentical(view.window, window)
        window.layoutIfNeeded()
        view.layoutIfNeeded()
        let selected = try XCTUnwrap(view.highlightedSelections?.first)
        XCTAssertEqual(selected.pages.first, document.page(at: 1))
        XCTAssertEqual(view.currentPage, document.page(at: 1))

        let last = try XCTUnwrap(document.page(at: 2))
        view.go(to: last)
        view.target = .init(page: 2, quote: "Cited passage")
        view.setNeedsLayout()
        view.layoutIfNeeded()
        XCTAssertEqual(view.currentPage, last)
    }

    func testRecordedCourseAnswersOpenTheCitedPageAndQuoteInPDFKit() throws {
        struct Course: Decodable { let files: [String: [String]] }
        struct Dataset: Decodable { let classes: [String: Course] }
        struct Reading: Decodable { let pages: [String] }
        struct Pairs: Decodable { let files: [String: Reading] }
        struct Reference: Decodable { let document_id: String; let page: Int; let preview: String }
        struct Answer: Decodable { let citations: [Reference] }
        struct Result: Decodable { let answer: Answer }
        func fixture<T: Decodable>(_ name: String, _ type: T.Type) throws -> T {
            let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: name, withExtension: "json"))
            return try JSONDecoder().decode(type, from: Data(contentsOf: url))
        }
        let courses = try fixture("class-evidence", Dataset.self)
        var sources = try fixture("open-citation-cases", Pairs.self).files.mapValues(\.pages)
        for course in courses.classes.values {
            for (id, file) in course.files { sources[id] = Array(file.dropFirst()) }
        }
        let answers = try fixture("class-evidence-results", [String: Result].self)
        let references = answers.values.flatMap { $0.answer.citations }
        let originals = sources.mapValues { pages in
            UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 1400, height: 600)).pdfData { context in
                for text in pages {
                    context.beginPage()
                    (text as NSString).draw(at: CGPoint(x: 20, y: 60), withAttributes: [.font: UIFont.systemFont(ofSize: 12)])
                }
            }
        }
        let view = PDFView(frame: CGRect(x: 0, y: 0, width: 390, height: 844))
        view.displayMode = .singlePage
        XCTAssertEqual(references.count, 36)
        for ref in references {
            let bytes = try XCTUnwrap(originals[ref.document_id])
            let document = try XCTUnwrap(PDFDocument(data: bytes))
            view.document = document
            view.layoutIfNeeded()
            ReadingPDFView.open(page: ref.page, quote: ref.preview, in: view)
            XCTAssertEqual(view.currentPage, document.page(at: ref.page - 1), ref.document_id)
            XCTAssertEqual(view.highlightedSelections?.first?.string, ref.preview, ref.document_id)
        }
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
        let reply = try await StudyWorkspace.reply(user.uid, data: ["query": "What reference exposure does the Linden observatory use?", "class_id": courseID]) { question, classID, sessionID, turn, continuing in
            XCTAssertEqual(classID, courseID); XCTAssertFalse(continuing)
            let session = try XCTUnwrap(sessionID)
            let result = "37 milliseconds. [CITE:1]"
            let citations = [["id":"1","document_id":source.id,"source":source.name,"preview":text]]
            let encoded = try JSONSerialization.data(withJSONObject: ["content":result,"citations":citations])
            let stamp = ISO8601DateFormatter().string(from: Date())
            let ref = Firestore.firestore().collection("studyWorkspaces").document(user.uid).collection("threads").document(session)
            let batch = Firestore.firestore().batch()
            batch.setData(["name":question,"created":stamp,"updated":stamp,"started":stamp,"pending":"","course":courseID,"count":1],forDocument:ref)
            batch.setData(["status":"ready","ordinal":1,"started":stamp,"finished":stamp,"question":question,"course":courseID,
                           "answer":String(decoding:encoded,as:UTF8.self)],forDocument:ref.collection("turns").document(turn))
            try await batch.commit()
            return (result,citations)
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

    func testReopenedSemesterIncludesLegacyAndPagedCitations() async throws {
        guard LocalDevelopment.enabled else { throw XCTSkip("Uses isolated Firebase emulators") }
        let account = AuthenticationManager.shared
        let email = "semester-\(UUID().uuidString)@example.test", password = UUID().uuidString
        try await account.signUp(email: email, password: password, displayName: "Reader")
        defer { try? account.signOut() }
        let uid = try XCTUnwrap(account.user?.uid)
        let db = Firestore.firestore(), session = UUID().uuidString
        let root = db.collection("studyWorkspaces").document(uid)
        let thread = root.collection("threads").document(session)
        let passage = "The original count was seven."
        let source = ReadingSource(id: UUID().uuidString, name: "Field notebook.txt", mime: "text/plain",
                                   pages: [passage], original: Data(passage.utf8))
        _ = try await ReadingNotebook.save(source, owner: uid)
        let citation: [String: Any] = ["id": "1", "document_id": source.id, "source": source.name, "page": 1, "preview": passage]
        let legacy: [String: Any] = ["id": session, "name": "Fieldwork", "messages": [
            ["role": "assistant", "content": "Seven. [CITE:1]", "timestamp": "2025-09-01T09:00:00Z", "citations": [citation]]]]
        let oldState = try JSONSerialization.data(withJSONObject: ["classes": [], "sessions": [legacy]])
        try await root.setData(["version": 1, "state": String(decoding: oldState, as: UTF8.self)])
        let stamp = "2026-01-12T10:00:00Z"
        let batch = db.batch()
        batch.setData(["name": "Fieldwork", "course": "", "created": stamp, "updated": stamp,
                       "pending": "", "started": stamp, "count": 42], forDocument: thread)
        for number in 1...42 {
            let answer = try JSONSerialization.data(withJSONObject: [
                "content": String(repeating: "field notes ", count: 1024), "citations": [citation]] as [String: Any])
            batch.setData(["status": "ready", "ordinal": number, "started": stamp, "finished": stamp,
                           "question": "Week \(number)", "course": "", "answer": String(decoding: answer, as: UTF8.self)],
                          forDocument: thread.collection("turns").document(UUID().uuidString))
        }
        try await batch.commit()
        try account.signOut()
        try await account.signIn(email: email, password: password)

        func page(_ before: Int? = nil) async throws -> [String: Any] {
            let path = "/sessions/\(session)/messages" + (before.map { "/\($0)" } ?? "")
            let data = try await StudyWorkspace.handle(endpoint: path, method: "GET", body: nil)
            return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        }
        let newest = try await page()
        XCTAssertEqual((newest["messages"] as? [[String: Any]])?.count, 40)
        let middle = try await page(try XCTUnwrap(newest["before"] as? Int))
        XCTAssertEqual((middle["messages"] as? [[String: Any]])?.count, 40)
        let oldest = try await page(try XCTUnwrap(middle["before"] as? Int))
        let rows = try XCTUnwrap(oldest["messages"] as? [[String: Any]])
        XCTAssertNil(oldest["before"])
        XCTAssertEqual(rows.count, 5)
        let saved = try XCTUnwrap((rows.first?["citations"] as? [[String: Any]])?.first)
        let library = try await ReadingNotebook.load(uid)
        let original = try XCTUnwrap(library.first { $0.id == saved["document_id"] as? String })
        XCTAssertEqual(original.pages.first, saved["preview"] as? String)
        XCTAssertEqual(original.original, Data(passage.utf8))

        let followUp = "What count did the original notebook give?"
        let reply = try await StudyWorkspace.reply(uid, data: ["query": followUp, "session_id": session]) {
            question, _, target, turn, continuing in
            XCTAssertTrue(continuing)
            XCTAssertEqual(target, session)
            let result = try JSONSerialization.data(withJSONObject: ["content": passage, "citations": [citation]])
            let save = db.batch()
            save.updateData(["count": 43], forDocument: thread)
            save.setData(["status": "ready", "ordinal": 43, "question": question, "course": "",
                          "started": stamp, "finished": stamp, "answer": String(decoding: result, as: UTF8.self)],
                         forDocument: thread.collection("turns").document(turn))
            try await save.commit()
            return (passage, [citation])
        }
        XCTAssertEqual(reply["session_id"] as? String, session)
        try account.signOut()
        try await account.signIn(email: email, password: password)
        let restored = try await page()
        let latest = try XCTUnwrap(restored["messages"] as? [[String: Any]])
        XCTAssertEqual(latest.suffix(2).first?["content"] as? String, followUp)
        XCTAssertEqual(latest.last?["content"] as? String, passage)
        try await ReadingNotebook.eraseAccount(try XCTUnwrap(account.user), password: password)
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
