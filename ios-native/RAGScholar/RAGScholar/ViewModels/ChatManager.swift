import Combine
import Foundation
import FirebaseAuth

/// Each open conversation owns its pending request, draft and visible messages.
@MainActor
final class StudyConversation: ObservableObject, Identifiable {
    let id = UUID()
    let classID: String?
    @Published var sessionID: String?
    @Published var draft: String
    @Published var messages: [Message] = []
    @Published var olderPage: Int?
    @Published var isLoading = false
    @Published var isSending = false
    @Published var error: String?
    var loaded = false

    init(classID: String?, sessionID: String? = nil, draft: String = "") {
        self.classID = classID
        self.sessionID = sessionID
        self.draft = draft
    }
}

@MainActor
final class ChatManager: ObservableObject {
    static let shared = ChatManager()

    @Published private(set) var sessions: [ChatSession] = []
    @Published private(set) var active = StudyConversation(classID: nil)
    @Published private(set) var historyError: String?
    private let defaults: UserDefaults
    private let api = APIService.shared
    private let submit: (ChatRequest) async throws -> ChatResponse
    private var account: String?
    private var hasHistory = false
    private var historyRevision = 0
    private var places = SavedPlaces()
    private var threads: [ThreadKey: StudyConversation] = [:]

    private struct ThreadKey: Hashable {
        let course: String?
        let session: String?
    }

    private struct SavedPlaces: Codable {
        var selections: [String: String] = [:]
        var drafts: [String: [String: String]] = [:]
    }

    init(defaults: UserDefaults = .standard, submit: @escaping (ChatRequest) async throws -> ChatResponse = { request in
        try await APIService.shared.sendMessage(query: request.query, sessionId: request.sessionId,
            classId: request.classId, className: request.className, domainType: request.domainType)
    }) {
        self.defaults = defaults
        self.submit = submit
    }

    func selectAccount(_ uid: String?) {
        guard uid != account else { return }
        account = uid
        sessions = []
        threads = [:]
        hasHistory = false
        historyError = nil
        historyRevision += 1
        places = SavedPlaces()
        if let uid, let data = defaults.data(forKey: "study.conversations." + uid),
           let saved = try? JSONDecoder().decode(SavedPlaces.self, from: data) {
            places = saved
        }
        active = StudyConversation(classID: nil)
    }

    private func savePlaces() {
        guard let account, let data = try? JSONEncoder().encode(places) else { return }
        defaults.set(data, forKey: "study.conversations." + account)
    }

    func history(for classID: String?) -> [ChatSession] {
        sessions.filter { $0.classId == classID }
    }

    func refreshHistory() async {
        guard let owner = account else { return }
        historyRevision += 1
        let revision = historyRevision
        do {
            let fetched = try await api.fetchSessions()
            guard account == owner, revision == historyRevision else { return }
            sessions = fetched.sorted { ($0.updatedAt ?? "") > ($1.updatedAt ?? "") }
            historyError = nil
            hasHistory = true
            if active.draft.isEmpty && !active.isSending && active.messages.isEmpty {
                showClass(active.classID)
            }
        } catch {
            if account == owner, revision == historyRevision { historyError = error.localizedDescription }
        }
    }

    func showClass(_ classID: String?) {
        let key = classID ?? ""
        let selected = places.selections[key]
        if let selected, !selected.isEmpty,
           !hasHistory || history(for: classID).contains(where: { $0.id == selected }) {
            activate(classID: classID, sessionID: selected)
        } else if selected != "", let recent = history(for: classID).first {
            activate(classID: classID, sessionID: recent.id)
        } else {
            activate(classID: classID, sessionID: nil)
        }
    }

    func open(_ session: ChatSession) {
        remember(session.id, in: session.classId)
        activate(classID: session.classId, sessionID: session.id)
    }

    func newChat(in classID: String?) {
        remember(nil, in: classID)
        activate(classID: classID, sessionID: nil)
    }

    private func activate(classID: String?, sessionID: String?) {
        let key = ThreadKey(course: classID, session: sessionID)
        let thread = threads[key] ?? StudyConversation(classID: classID, sessionID: sessionID,
            draft: places.drafts[classID ?? ""]?[sessionID ?? ""] ?? "")
        threads[key] = thread
        if active !== thread { active = thread }
        if sessionID != nil, !thread.loaded, !thread.isLoading {
            Task { await loadMessages(in: thread) }
        }
    }

    private func remember(_ sessionID: String?, in classID: String?) {
        places.selections[classID ?? ""] = sessionID ?? ""
        savePlaces()
    }

    func setDraft(_ text: String, in thread: StudyConversation) {
        thread.draft = text
        let course = thread.classID ?? ""
        places.drafts[course, default: [:]][thread.sessionID ?? ""] = text.isEmpty ? nil : text
        if places.drafts[course]?.isEmpty == true { places.drafts[course] = nil }
        if active === thread { remember(thread.sessionID, in: thread.classID) }
        else { savePlaces() }
    }

    func loadMessages(in thread: StudyConversation, earlier: Bool = false) async {
        guard let id = thread.sessionID, !thread.isLoading, let owner = account else { return }
        if earlier ? thread.olderPage == nil : thread.loaded { return }
        thread.isLoading = true
        thread.error = nil
        defer { thread.isLoading = false }
        do {
            let page = try await api.fetchSessionMessages(sessionId: id, before: earlier ? thread.olderPage : nil)
            guard account == owner else { return }
            if earlier { thread.messages.insert(contentsOf: page.messages, at: 0) }
            else { thread.messages = page.messages }
            thread.olderPage = page.before
            thread.loaded = true
        } catch {
            if account == owner { thread.error = error.localizedDescription }
        }
    }

    func send(in thread: StudyConversation, course: UserClass?) async {
        let query = thread.draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let owner = account, thread.classID == course?.id, !query.isEmpty,
              !thread.isSending, !thread.isLoading, thread.sessionID == nil || thread.loaded else { return }
        let originalID = thread.sessionID
        let key = ThreadKey(course: thread.classID, session: originalID)
        let userMessage = Message(role: .user, content: query)
        thread.isSending = true
        thread.error = nil
        setDraft("", in: thread)
        thread.messages.append(userMessage)
        defer { thread.isSending = false }
        do {
            let response = try await submit(ChatRequest(query: query, sessionId: originalID,
                classId: course?.id, className: course?.name, domainType: course?.domainType))
            guard account == owner, threads[key] === thread else { return }
            thread.messages.append(Message(role: .assistant, content: response.response, citations: response.citations))
            thread.loaded = true
            if originalID == nil {
                let stillSelected = places.selections[thread.classID ?? ""] == ""
                threads.removeValue(forKey: key)
                let courseKey = thread.classID ?? ""
                if let followUp = places.drafts[courseKey]?.removeValue(forKey: "") {
                    places.drafts[courseKey, default: [:]][response.sessionId] = followUp
                    savePlaces()
                }
                thread.sessionID = response.sessionId
                threads[ThreadKey(course: thread.classID, session: response.sessionId)] = thread
                if stillSelected { remember(response.sessionId, in: thread.classID) }
            }
            let existing = sessions.first { $0.id == response.sessionId }
            let now = ISO8601DateFormatter().string(from: Date())
            let updated = ChatSession(id: response.sessionId, name: response.chatName ?? existing?.name ?? query,
                messageCount: (existing?.messageCount ?? 0) + 2, createdAt: existing?.createdAt ?? now,
                updatedAt: now, classId: thread.classID, preview: existing?.preview,
                className: course?.name, domain: course?.domainType.rawValue)
            historyRevision += 1
            sessions.removeAll { $0.id == updated.id }
            sessions.insert(updated, at: 0)
            HapticManager.shared.success()
            if Auth.auth().currentUser?.uid == owner { await RewardsManager.shared.trackQuestionAsked() }
        } catch {
            guard account == owner, threads[key] === thread else { return }
            thread.messages.removeAll { $0.id == userMessage.id }
            if thread.draft.isEmpty { setDraft(query, in: thread) }
            thread.error = error.localizedDescription
        }
    }

    func forgetClass(_ classID: String) {
        historyRevision += 1
        sessions.removeAll { $0.classId == classID }
        threads = threads.filter { $0.key.course != classID }
        places.selections[classID] = nil
        places.drafts[classID] = nil
        savePlaces()
    }

    func rename(_ session: ChatSession, to name: String) async throws {
        let owner = account
        try await api.updateSession(id: session.id, name: name)
        guard owner == account else { return }
        historyRevision += 1
        if let index = sessions.firstIndex(where: { $0.id == session.id }) { sessions[index].name = name }
    }

    func delete(_ session: ChatSession) async throws {
        let owner = account
        try await api.deleteSession(id: session.id)
        guard owner == account else { return }
        historyRevision += 1
        sessions.removeAll { $0.id == session.id }
        threads.removeValue(forKey: ThreadKey(course: session.classId, session: session.id))
        let key = session.classId ?? ""
        places.drafts[key]?[session.id] = nil
        if places.selections[key] == session.id { places.selections[key] = nil }
        savePlaces()
        if active.sessionID == session.id { showClass(session.classId) }
    }
}
