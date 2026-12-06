//
//  AuthenticationManager.swift
//  RAGScholar
//
//  Manages user authentication with Firebase
//

import Foundation
import FirebaseAuth
import Combine

struct UserProfile: Codable {
    let id: String
    let email: String
    let name: String?
    let createdAt: String?  // Made optional to handle missing field
    let isActive: Bool?
    let stats: Stats?
    let profile: Profile?
    let achievements: [Achievement]?
    let totalPoints: Int?

    struct Stats: Codable {
        let totalPoints: Int?
        let totalChats: Int?
        let documentsUploaded: Int?
        enum CodingKeys: String, CodingKey {
            case totalPoints = "total_points"
            case totalChats = "total_chats"
            case documentsUploaded = "documents_uploaded"
        }
    }

    struct Profile: Codable {
        let bio: String?
        let researchInterests: [String]?
        let preferredDomains: [String]?
        let profileImage: String?
        enum CodingKeys: String, CodingKey {
            case bio
            case researchInterests = "research_interests"
            case preferredDomains = "preferred_domains"
            case profileImage = "profile_image"
        }
    }

    enum CodingKeys: String, CodingKey {
        case id, email, name, stats, profile, achievements
        case createdAt = "created_at"
        case isActive = "is_active"
        case totalPoints = "total_points"
    }
}

@MainActor
class AuthenticationManager: ObservableObject {
    static let shared = AuthenticationManager()

    @Published var user: User?
    @Published var userProfile: UserProfile?
    @Published var isAuthenticated = false
    @Published var isLoading = true
    @Published var error: String?

    private var authStateHandle: AuthStateDidChangeListenerHandle?

    private init() {
        registerAuthStateHandler()
    }

    private func registerAuthStateHandler() {
        authStateHandle = Auth.auth().addStateDidChangeListener { [weak self] _, user in
            Task { @MainActor in
                RewardsManager.shared.selectReader(user?.uid)
                self?.user = user
                self?.isAuthenticated = user != nil
                self?.isLoading = false

                if let user {
                    do {
                        try await user.reload()
                    } catch let error as NSError {
                        let invalid: [AuthErrorCode] = [.userDisabled, .userNotFound, .invalidUserToken, .userTokenExpired]
                        if error.domain == AuthErrors.domain,
                           invalid.contains(where: { $0.rawValue == error.code }),
                           Auth.auth().currentUser?.uid == user.uid {
                            try? self?.signOut()
                        }
                        return
                    }
                    guard Auth.auth().currentUser?.uid == user.uid else { return }
                    await self?.fetchUserProfile()
                } else {
                    self?.userProfile = nil
                }
            }
        }
    }

    func fetchUserProfile() async {
        guard let uid = user?.uid else { return }

        do {
            // Use APIService instead of manual request
            let profile = try await APIService.shared.getCurrentUser()
            guard Auth.auth().currentUser?.uid == uid else { return }
            self.userProfile = profile
        } catch {
            // Silent fail - profile not critical for app function
        }
    }

    func signIn(email: String, password: String) async throws {
        isLoading = true
        defer { isLoading = false }
        error = nil

        do {
            let result = try await Auth.auth().signIn(withEmail: email, password: password)
            user = result.user
            isAuthenticated = true
            await fetchUserProfile()
        } catch {
            self.error = error.localizedDescription
            throw error
        }

    }

    func signUp(email: String, password: String, displayName: String?) async throws {
        isLoading = true
        defer { isLoading = false }
        error = nil

        do {
            let result = try await Auth.auth().createUser(withEmail: email, password: password)
            user = result.user

            // Update display name if provided
            if let displayName = displayName {
                let changeRequest = result.user.createProfileChangeRequest()
                changeRequest.displayName = displayName
                try await changeRequest.commitChanges()
            }

            isAuthenticated = true
            await fetchUserProfile()
        } catch {
            self.error = error.localizedDescription
            throw error
        }

    }

    func signOut() throws {
        try Auth.auth().signOut()
        ClassManager.shared.classes = []
        ClassManager.shared.activeClass = nil
        DocumentManager.shared.documents = []
        ChatManager.shared.currentSession = nil
        ChatManager.shared.messages = []
        ChatManager.shared.sessions = []
        RewardsManager.shared.clearCache()
        user = nil
        userProfile = nil
        isAuthenticated = false
    }

    func resetPassword(email: String) async throws {
        try await Auth.auth().sendPasswordReset(withEmail: email)
    }

    func refreshUser() async {
        if let currentUser = Auth.auth().currentUser {
            try? await currentUser.reload()
            self.user = Auth.auth().currentUser
        }
    }

    func updateDisplayName(_ newDisplayName: String) async throws {
        guard let currentUser = Auth.auth().currentUser else { return }

        let changeRequest = currentUser.createProfileChangeRequest()
        changeRequest.displayName = newDisplayName
        try await changeRequest.commitChanges()

        try? await currentUser.reload()
        self.user = Auth.auth().currentUser
    }

    func updateUserProfile(bio: String? = nil, researchInterests: [String]? = nil, preferredDomains: [String]? = nil, profileImage: String? = nil) async throws {
        guard let user = user else { return }

        let token = try await user.getIDToken()
        let baseURL = APIService.shared.getBaseURL()

        guard let url = URL(string: "\(baseURL)/user/profile") else { return }

        var request = URLRequest(url: url)
        request.httpMethod = "PUT"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        var body: [String: Any] = [:]
        if let bio = bio { body["bio"] = bio }
        if let researchInterests = researchInterests { body["research_interests"] = researchInterests }
        if let preferredDomains = preferredDomains { body["preferred_domains"] = preferredDomains }
        if let profileImage = profileImage { body["profile_image"] = profileImage }

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (_, _) = try await URLSession.shared.data(for: request)
        await fetchUserProfile()
    }

    deinit {
        if let handle = authStateHandle {
            Auth.auth().removeStateDidChangeListener(handle)
        }
    }
}
