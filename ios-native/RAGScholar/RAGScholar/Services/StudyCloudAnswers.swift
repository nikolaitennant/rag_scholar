import FirebaseAuth
import Foundation
import UIKit

enum StudyCloudAnswers {
    typealias Row = [String: Any]

    private static func error(_ message: String) -> NSError {
        NSError(domain: "StudyAnswers", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }

    @MainActor
    private static func consent(_ uid: String) async throws {
        let key = "rag-scholar.openai-study-v1." + uid
        if UserDefaults.standard.bool(forKey: key) { return }
        guard let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive }),
            var presenter = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else {
            throw error("Open study chat and try again.")
        }
        while let next = presenter.presentedViewController { presenter = next }
        let allowed = await withCheckedContinuation { (continuation: CheckedContinuation<Bool, Never>) in
            let dialog = UIAlertController(title: "Use OpenAI for study chat?",
                message: "When you ask, RAG Scholar sends OpenAI your question, recent messages in this chat and relevant excerpts from your selected readings. Your sources remain available without study chat.",
                preferredStyle: .alert)
            dialog.addAction(UIAlertAction(title: "Just read", style: .cancel) { _ in continuation.resume(returning: false) })
            dialog.addAction(UIAlertAction(title: "Use OpenAI", style: .default) { _ in continuation.resume(returning: true) })
            presenter.present(dialog, animated: true)
        }
        guard allowed, Auth.auth().currentUser?.uid == uid else { throw error("Your question was not sent.") }
        UserDefaults.standard.set(true, forKey: key)
    }

    static func answer(_ question: String, classID: String? = nil, sessionID: String? = nil,
                       sourceID: String? = nil, previous: [String: String]? = nil) async throws -> (String, [Row]) {
        guard let user = Auth.auth().currentUser else { throw ReadingError.signInAgain }
        try await consent(user.uid)
        var request = URLRequest(url: URL(string: "https://rag-scholar-study-answers.nikolaitennant.workers.dev/study")!)
        request.httpMethod = "POST"
        request.timeoutInterval = 150
        request.setValue("Bearer " + (try await user.getIDToken()), forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        var body: Row = ["question": question]
        if let classID { body["classId"] = classID }
        if let sessionID { body["sessionId"] = sessionID }
        if let sourceID { body["sourceId"] = sourceID }
        if let previous { body["previous"] = previous }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: request)
        return try decode(data, status: (response as? HTTPURLResponse)?.statusCode)
    }

    static func decode(_ data: Data, status: Int?) throws -> (String, [Row]) {
        let result = try JSONSerialization.jsonObject(with: data) as? Row
        guard status == 200 else {
            throw error(result?["error"] as? String ?? "The study service is temporarily unavailable.")
        }
        guard let answer = result?["content"] as? String, let citations = result?["citations"] as? [Row] else {
            throw error("The answer service returned an incomplete reply. Please try again.")
        }
        return (answer, citations)
    }
}
