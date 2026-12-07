//
//  ClassManager.swift
//  RAGScholar
//
//  Manages user classes and active class selection
//

import Foundation
import Combine

@MainActor
class ClassManager: ObservableObject {
    static let shared = ClassManager()

    @Published var classes: [UserClass] = []
    @Published var activeClass: UserClass?
    @Published var isLoading = false
    @Published var error: String?

    private let apiService = APIService.shared
    private var lastFetchTime: Date?
    private let cacheTimeout: TimeInterval = 60 // 1 minute cache

    private var reader: String?
    private init() {}

    func selectReader(_ uid: String?) {
        guard reader != uid else { return }
        reader = uid
        classes = []
        activeClass = nil
        lastFetchTime = nil
        error = nil
        isLoading = uid != nil
    }

    private var preferenceKey: String { "activeClassId." + (reader ?? "") }

    private func saveActiveClassToStorage() {
        guard reader != nil else { return }
        UserDefaults.standard.set(activeClass?.id, forKey: preferenceKey)
    }

    // MARK: - API Methods

    func fetchClasses(force: Bool = false) async {
        // Check cache unless forced refresh
        if !force, let lastFetch = lastFetchTime,
           Date().timeIntervalSince(lastFetch) < cacheTimeout,
           !classes.isEmpty {
            print("📦 Using cached classes")
            return
        }

        isLoading = true
        error = nil

        let owner = reader
        do {
            let fetched = try await apiService.fetchClasses()
            guard owner == reader else { return }
            classes = fetched
            lastFetchTime = Date()
            let defaults = UserDefaults.standard
            let savedID = defaults.string(forKey: preferenceKey) ?? defaults.string(forKey: "activeClassId")
            activeClass = fetched.first { $0.id == savedID } ?? fetched.first
            saveActiveClassToStorage()
        } catch {
            guard owner == reader else { return }
            self.error = error.localizedDescription
        }

        isLoading = false
    }

    @discardableResult
    func createClass(name: String, domainType: DomainType, description: String?, kind: String = "class") async -> UserClass? {
        isLoading = true
        error = nil

        let owner = reader
        defer { if owner == reader { isLoading = false } }
        do {
            let newClass = try await apiService.createClass(
                name: name,
                domainType: domainType,
                description: description,
                kind: kind
            )
            guard owner == reader else { return nil }
            classes.append(newClass)

            // Auto-select newly created class
            selectClass(newClass)

            // Fetch achievements to check for newly unlocked achievements
            await RewardsManager.shared.fetchAchievements()
            await RewardsManager.shared.fetchUserStats()

            // Add haptic feedback
            HapticManager.shared.success()
            return newClass
        } catch {
            if owner == reader { self.error = error.localizedDescription }
            HapticManager.shared.error()
            return nil
        }
    }

    func updateClass(_ classId: String, name: String, domainType: DomainType, description: String?) async {
        isLoading = true
        error = nil

        let owner = reader
        defer { if reader == owner { isLoading = false } }
        do {
            try await apiService.updateClass(id: classId, name: name, domainType: domainType, description: description)
            guard reader == owner else { return }

            // Update local state
            if let index = classes.firstIndex(where: { $0.id == classId }) {
                classes[index].name = name
                classes[index].domainType = domainType
                classes[index].description = description

                // Update active class if needed
                if activeClass?.id == classId {
                    activeClass = classes[index]
                }
            }

            HapticManager.shared.success()
        } catch {
            guard reader == owner else { return }
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func deleteClass(_ classId: String) async {
        isLoading = true
        error = nil

        let owner = reader
        defer { if reader == owner { isLoading = false } }
        do {
            try await apiService.deleteClass(id: classId)
            guard reader == owner else { return }
            ChatManager.shared.forgetClass(classId)

            // Remove from local state
            classes.removeAll(where: { $0.id == classId })

            // If deleting active class, select first available or clear
            if activeClass?.id == classId {
                if let firstClass = classes.first {
                    selectClass(firstClass)
                } else {
                    activeClass = nil
                    saveActiveClassToStorage()
                }
            }

            HapticManager.shared.success()
        } catch {
            guard reader == owner else { return }
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func selectClass(_ userClass: UserClass) {
        activeClass = userClass
        saveActiveClassToStorage()
        HapticManager.shared.selectionFeedback()
    }
}
