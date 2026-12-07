import FirebaseAuth
import Foundation
import UIKit

enum StudyCloudAnswers {
    typealias Row = [String: Any]
    struct Allowance: Decodable {
        let plan: String
        let answersPerDay: Int
        let requestsPerDay: Int
        let answersRemaining: Int
        let requestsRemaining: Int
    }
    static func permissionKey(_ uid: String) -> String { "rag-scholar.openai-study-v2." + uid }

    private static func error(_ message: String) -> NSError {
        NSError(domain: "StudyAnswers", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }

    @MainActor
    private static func consent(_ uid: String) async throws {
        let key = permissionKey(uid)
        if UserDefaults.standard.bool(forKey: key) { return }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }),
            var presenter = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else {
            throw error("Open study chat and try again.")
        }
        while let next = presenter.presentedViewController { presenter = next }
        let allowed = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let dialog = UIAlertController(title: "Use OpenAI for study chat?",
                message: "OpenAI receives the text of selected readings to build a private search index, including new uploads from this device after you agree. Removing a reading deletes its index. For answers, OpenAI receives your question, recent messages and relevant passages.",
                preferredStyle: .alert)
            dialog.addAction(UIAlertAction(title: "Just read", style: .cancel) { _ in continuation.resume(returning: false) })
            dialog.addAction(UIAlertAction(title: "Use OpenAI", style: .default) { _ in continuation.resume(returning: true) })
            presenter.present(dialog, animated: true)
        }
        guard allowed, Auth.auth().currentUser?.uid == uid else { throw error("Your question was not sent.") }
        UserDefaults.standard.set(true, forKey: key)
    }

    private static func send(_ body: Row?, to route: String, user: User, timeout: TimeInterval, refreshToken: Bool = false) async throws -> (Data, URLResponse) {
        var request = URLRequest(url: URL(string: "https://rag-scholar-study-answers.nikolaitennant.workers.dev/" + route)!)
        request.timeoutInterval = timeout
        request.setValue("Bearer " + (try await user.getIDToken(forcingRefresh: refreshToken)), forHTTPHeaderField: "Authorization")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        } else {
            request.httpMethod = "GET"
            request.cachePolicy = .reloadIgnoringLocalCacheData
        }
        return try await URLSession.shared.data(for: request)
    }

    static func allowance(for user: User) async throws -> Allowance {
        let (data, response) = try await send(nil, to: "allowance", user: user, timeout: 15, refreshToken: true)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw error("Could not load the account allowance.") }
        return try JSONDecoder().decode(Allowance.self, from: data)
    }

    static func indexSavedReading(_ sourceID: String, owner uid: String) async {
        guard UserDefaults.standard.bool(forKey: permissionKey(uid)),
              let user = Auth.auth().currentUser, user.uid == uid else { return }
        // The original is already saved. A later question retries an interrupted index.
        _ = try? await send(["sourceId": sourceID, "semanticConsentVersion": 2], to: "index", user: user, timeout: 35)
    }

    static func answer(_ question: String, classID: String? = nil, sessionID: String? = nil,
                       sourceID: String? = nil, previous: [String: String]? = nil, turnID: String? = nil, continuing: Bool = false) async throws -> (String, [Row]) {
        guard let user = Auth.auth().currentUser else { throw ReadingError.signInAgain }
        try await consent(user.uid)
        var body: Row = ["question": question, "semanticConsentVersion": 2]
        if let classID { body["classId"] = classID }
        if let sessionID { body["sessionId"] = sessionID }
        if let turnID { body["turnId"] = turnID; body["continuing"] = continuing }
        if let sourceID { body["sourceId"] = sourceID }
        if let previous { body["previous"] = previous }
        let (data, response) = try await send(body, to: "study", user: user, timeout: 150)
        return try decode(data, status: (response as? HTTPURLResponse)?.statusCode)
    }

    static func decode(_ data: Data, status: Int?) throws -> (String, [Row]) {
        let result = try JSONSerialization.jsonObject(with: data) as? Row
        guard status == 200 else {
            throw NSError(domain: "StudyAnswers", code: status ?? 503, userInfo: [NSLocalizedDescriptionKey: result?["error"] as? String ?? "The study service is temporarily unavailable."])
        }
        guard let answer = result?["content"] as? String, let citations = result?["citations"] as? [Row] else {
            throw error("The answer service returned an incomplete reply. Please try again.")
        }
        return (answer, citations)
    }
}
