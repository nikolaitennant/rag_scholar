//
//  RAGScholarApp.swift
//  RAGScholar
//
//  Native iOS Application for RAG Scholar
//  Created: 2025
//

import SwiftUI
import FirebaseCore
import FirebaseAuth
import FirebaseFirestore

enum LocalDevelopment {
    /// Allows the hosted Firestore workspace to be exercised against a disposable Firebase project.
    static var usesFirebaseEmulators: Bool {
        #if DEBUG && targetEnvironment(simulator)
        return enabled || ProcessInfo.processInfo.environment["RAG_USE_WORKSPACE_EMULATORS"] == "1"
        #else
        return false
        #endif
    }

    static var enabled: Bool {
        #if DEBUG && targetEnvironment(simulator)
        let environment = ProcessInfo.processInfo.environment
        return environment["RAG_USE_EMULATORS"] == "1" || environment["XCTestConfigurationFilePath"] != nil
        #else
        return false
        #endif
    }
}

@main
struct RAGScholarApp: App {
    init() {
        if LocalDevelopment.usesFirebaseEmulators {
            let options = FirebaseOptions(googleAppID: "1:123456789:ios:0000000000000000", gcmSenderID: "123456789")
            options.projectID = "demo-rag-scholar"
            // Firebase Installations validates the shape before Auth can connect to its emulator.
            options.apiKey = "A" + String(repeating: "0", count: 38)
            FirebaseApp.configure(options: options)
            Auth.auth().useEmulator(withHost: "127.0.0.1", port: 19099)
            let database = Firestore.firestore()
            let settings = database.settings
            settings.host = "127.0.0.1:18080"
            settings.isSSLEnabled = false
            database.settings = settings
        } else {
            FirebaseApp.configure()
        }
        UserDefaults.standard.removeObject(forKey: "api_key")
    }

    @StateObject private var themeManager = ThemeManager.shared

    @StateObject private var authManager = AuthenticationManager.shared
    @StateObject private var classManager = ClassManager.shared
    @StateObject private var chatManager = ChatManager.shared
    @StateObject private var documentManager = DocumentManager.shared
    @StateObject private var rewardsManager = RewardsManager.shared
    @StateObject private var navigationManager = NavigationManager.shared

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(authManager)
                .environmentObject(classManager)
                .environmentObject(chatManager)
                .environmentObject(documentManager)
                .environmentObject(rewardsManager)
                .environmentObject(navigationManager)
                .environmentObject(themeManager)
                .preferredColorScheme(themeManager.appearance.scheme)
                .task { themeManager.observeAccount() }
        }
    }
}
