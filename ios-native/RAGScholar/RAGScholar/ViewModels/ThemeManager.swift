//
//  ThemeManager.swift
//  RAGScholar
//
//  Manages app theme colors and preferences
//

import SwiftUI
import Combine
import FirebaseAuth
import FirebaseFirestore

enum StudyAppearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: Self { self }
    var name: String { rawValue.capitalized }
    var scheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

@MainActor
class ThemeManager: ObservableObject {
    static let shared = ThemeManager()

    @Published var appearance: StudyAppearance {
        didSet { defaults.set(appearance.rawValue, forKey: "studyAppearance") }
    }

    @Published private(set) var wallet: StudyThemeWallet?
    @Published private(set) var storeError: String?
    private var accountListener: AuthStateDidChangeListenerHandle?
    private var walletListener: ListenerRegistration?
    private var walletOwner: String?

    func observeAccount() {
        guard accountListener == nil else { return }
        accountListener = Auth.auth().addStateDidChangeListener { [weak self] _, user in
            let id = user?.uid
            Task { @MainActor in self?.attach(to: id) }
        }
    }

    private func attach(to id: String?, retry: Bool = false) {
        guard retry || walletOwner != id else { return }
        walletListener?.remove()
        walletListener = nil
        wallet = nil
        storeError = nil
        walletOwner = id
        guard let id else { return }
        walletListener = StudyWorkspace.watchThemes(id) { [weak self] result in
            Task { @MainActor in
                guard let self, self.walletOwner == id else { return }
                switch result {
                case .success(let wallet):
                    self.wallet = wallet
                    self.storeError = nil
                case .failure:
                    self.storeError = "Your themes could not be loaded. Check your connection and try again."
                }
            }
        }
    }

    func retry() { attach(to: walletOwner, retry: true) }

    func choose(_ id: String) async throws {
        guard let walletOwner else { throw ReadingError.signInAgain }
        try await StudyWorkspace.selectTheme(id, owner: walletOwner)
    }

    var selectedTheme: StudyTheme? {
        let id = wallet?.active ?? "classic"
        return StudyTheme.catalogue.first { $0.id == id }
    }

    func workspaceAccent(_ scheme: ColorScheme) -> Color {
        selectedTheme?.accent(scheme) ?? .accentColor
    }

    func workspacePaper(_ scheme: ColorScheme) -> Color {
        selectedTheme?.paper(scheme) ?? (scheme == .dark ? Color(red: 0.11, green: 0.11, blue: 0.11) : .white)
    }

    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        if let value = defaults.string(forKey: "studyAppearance"), let saved = StudyAppearance(rawValue: value) {
            appearance = saved
        } else if defaults.object(forKey: "isDarkMode") != nil {
            appearance = defaults.bool(forKey: "isDarkMode") ? .dark : .light
        } else {
            appearance = .system
        }
    }
}
