//
//  HomeView.swift
//  RAGScholar
//
//  Home screen with greeting, learning progress, and recent chats
//

import SwiftUI
import FirebaseAuth

struct HomeView: View {
    @ObservedObject private var themeManager = ThemeManager.shared
    @EnvironmentObject var classManager: ClassManager
    @EnvironmentObject var chatManager: ChatManager
    @EnvironmentObject var rewardsManager: RewardsManager
    let openClasses: () -> Void
    let createClass: () -> Void
    let addReadings: () -> Void
    let openNewChat: () -> Void
    let openChat: (ChatSession) -> Void
    @EnvironmentObject var authManager: AuthenticationManager
    @Environment(\.colorScheme) var colorScheme

    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var isEditingSession: ChatSession?
    @State private var editedSessionName: String = ""
    @State private var deleting: ChatSession?
    @State private var problem: String?
    @AppStorage("userTimezone") private var timeZone = ""
    @State private var showSettings = false
    @State private var searchText = ""
    @State private var showRewardsPopup = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 14) {
                    if let theme = themeManager.selectedTheme {
                        ThemeArtwork(theme: theme, ratio: 3.2)
                            .clipShape(.rect(cornerRadius: 13))
                    }
                    if typeSize.isAccessibilitySize, let course = classManager.activeClass {
                        Text(course.name).font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
                    }
                    Text(greetingTextWithUsername)
                        .font(.system(.title, design: .serif).weight(.medium))
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityIdentifier("home-greeting")
                    if classManager.activeClass != nil {
                        Button {
                            addReadings()
                        } label: {
                            Label("Upload class documents", systemImage: "doc.badge.plus")
                                .frame(minHeight: 32)
                        }
                        .buttonStyle(.bordered)
                        .tint(themeManager.workspaceAccent(colorScheme))
                    } else {
                        Button {
                            if classManager.classes.isEmpty { createClass() } else { openClasses() }
                        } label: {
                            Label(classManager.classes.isEmpty ? "Create your first class" : "Choose a class",
                                  systemImage: "folder.badge.plus").frame(minHeight: 32)
                        }
                        .buttonStyle(.bordered)
                        .tint(themeManager.workspaceAccent(colorScheme))
                    }
                }
                .padding(.horizontal)

                // Learning Progress Card
                if let stats = rewardsManager.userStats {
                    LearningProgressCard(stats: stats, nextAchievement: rewardsManager.lockedAchievements.first?.name)
                        .contentShape(Rectangle())
                        .onTapGesture {
                            showRewardsPopup = true
                            HapticManager.shared.impact(.light)
                        }
                        .accessibilityAddTraits(.isButton)
                        .accessibilityAction { showRewardsPopup = true }
                        .accessibilityIdentifier("learning-progress")
                        .padding(.horizontal)
                }

                // Recent Chats Section
                VStack(alignment: .leading, spacing: 16) {
                    let headingLayout = typeSize.isAccessibilitySize
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                        : AnyLayout(HStackLayout())
                    headingLayout {
                        Text("Recent chats").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                        if !typeSize.isAccessibilitySize { Spacer() }
                        Button {
                            openNewChat()
                            HapticManager.shared.impact(.light)
                        } label: {
                            Label("New chat", systemImage: "square.and.pencil")
                                .font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 3).frame(minHeight: 32)
                        }
                        .buttonStyle(.glass)
                        .buttonBorderShape(.capsule)
                        .accessibilityLabel("Start a new chat")
                        .accessibilityIdentifier("home-new-chat")
                    }
                    .padding(.horizontal)

                    // Chat List
                    let recentChats = filteredChats

                    if let error = chatManager.historyError, recentChats.isEmpty {
                        Text(error).foregroundStyle(.secondary).padding(.horizontal)
                        Button("Reload chats") { Task { await chatManager.refreshHistory() } }.padding(.horizontal)
                    } else if !searchText.isEmpty && recentChats.isEmpty {
                        ContentUnavailableView.search(text: searchText)
                    } else if recentChats.isEmpty {
                        EmptyChatState()
                            .padding(.horizontal)
                    } else {
                        ForEach(recentChats) { session in
                            ChatListItem(
                                session: session,
                                isEditing: isEditingSession?.id == session.id,
                                editedName: $editedSessionName,
                                onTap: {
                                    openChat(session)
                                },
                                onEdit: {
                                    isEditingSession = session
                                    editedSessionName = session.name
                                },
                                onSaveEdit: {
                                    let name = editedSessionName.trimmingCharacters(in: .whitespacesAndNewlines)
                                    guard !name.isEmpty else { return }
                                    Task {
                                        do { try await chatManager.rename(session, to: name); isEditingSession = nil }
                                        catch { problem = error.localizedDescription }
                                    }
                                },
                                onDelete: {
                                    deleting = session
                                }
                            )
                            .padding(.horizontal)
                        }
                    }
                }
                .padding(.bottom, 20)
            }
            .padding(.vertical)
        }
        .background(themeManager.workspacePaper(colorScheme))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $searchText, placement: .toolbar, prompt: "Search chats")
        .searchToolbarBehavior(.minimize)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                ClassSwitcherButton(title: classManager.activeClass?.name ?? "Choose class", action: openClasses)
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Settings", systemImage: "gearshape") { showSettings = true }
                    .labelStyle(.iconOnly)
            }
        }
        .sheet(isPresented: $showSettings) {
            SettingsView()
        }
        .sheet(isPresented: $showRewardsPopup) {
            RewardsPopupView()
        }
        .task { await rewardsManager.fetchUserStats() }
        .onChange(of: classManager.activeClass?.id) { _, _ in
            searchText = ""
            isEditingSession = nil
        }
        .confirmationDialog("Delete this chat?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { session in
            Button("Delete chat", role: .destructive) {
                Task { do { try await chatManager.delete(session) } catch { problem = error.localizedDescription } }
            }
        } message: { Text($0.name) }
        .alert("Couldn’t update the chat", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
            Button("OK") {}
        } message: { Text(problem ?? "") }
    }

    private var filteredChats: [ChatSession] {
        let allChats = chatManager.history(for: classManager.activeClass?.id)

        if searchText.isEmpty {
            return Array(allChats.prefix(5))
        }

        return allChats.filter { session in
            session.name.localizedCaseInsensitiveContains(searchText)
        }
    }

    private var greetingTextWithUsername: String {
        var calendar = Calendar.autoupdatingCurrent
        if let zone = TimeZone(identifier: timeZone) { calendar.timeZone = zone }
        let hour = calendar.component(.hour, from: Date())
        let greeting: String
        if hour < 12 {
            greeting = "Good morning"
        } else if hour < 17 {
            greeting = "Good afternoon"  
        } else {
            greeting = "Good evening"
        }
        
        if let userName = getUserName() {
            return "\(greeting), \(userName)"
        } else {
            return greeting
        }
    }
    
    private func getUserName() -> String? {
        if let displayName = authManager.user?.displayName {
            return displayName
        } else if let email = authManager.user?.email {
            return email.split(separator: "@").first.map(String.init)
        }
        return nil
    }
}

// MARK: - Learning Progress Card

struct LearningProgressCard: View {
    let stats: UserStats
    let nextAchievement: String?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout())
            layout {
                Text("Learning Progress").font(.headline)
                if !typeSize.isAccessibilitySize { Spacer() }
                HStack(spacing: 6) {
                    Label("\(stats.totalPoints) pts", systemImage: "star.fill")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(.tint)
                    Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                }
            }

            layout {
                if let nextAchievement {
                    Text("Next: \(nextAchievement)")
                } else if stats.totalAchievements > 0 && stats.achievementsUnlocked == stats.totalAchievements {
                    Text("All earned")
                }
                if !typeSize.isAccessibilitySize { Spacer() }
                Text("\(stats.achievementsUnlocked)/\(stats.totalAchievements) achievements")
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)

            ProgressView(value: min(1, max(0, stats.progressToTotalPoints)))
                .accessibilityHidden(true)
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.background.secondary, in: .rect(cornerRadius: 18))
        .accessibilityElement(children: .combine)
    }
}

// MARK: - Chat List Item

struct ChatListItem: View {
    let session: ChatSession
    let isEditing: Bool
    @Binding var editedName: String
    let onTap: () -> Void
    let onEdit: () -> Void
    let onSaveEdit: () -> Void
    let onDelete: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "bubble.left").font(.title3).foregroundStyle(.tint).accessibilityHidden(true)

            if isEditing {
                TextField("Chat name", text: $editedName)
                    .font(.body.weight(.medium)).foregroundStyle(.primary)
                    .onSubmit {
                        onSaveEdit()
                    }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name)
                        .font(.body.weight(.medium)).foregroundStyle(.primary)
                        .lineLimit(typeSize.isAccessibilitySize ? nil : 2)

                    HStack(spacing: 12) {
                        if let count = session.messageCount {
                            Label("\(count)", systemImage: "message")
                        }

                        if let updatedAt = Date.studyTimestamp(session.updatedAt) {
                            Text(formatTimestamp(updatedAt))
                        }
                    }
                    .font(.caption).foregroundStyle(.secondary)
                }
            }

            Spacer()

            if !isEditing {
                Image(systemName: "chevron.forward").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            }
        }
        .padding(16)
        .background(.quaternary.opacity(0.45), in: .rect(cornerRadius: 16))
        .contentShape(Rectangle())
        .onTapGesture {
            if !isEditing {
                onTap()
            }
        }
        .contextMenu {
            Button("Rename", systemImage: "pencil", action: onEdit)
            Button("Delete", systemImage: "trash", role: .destructive, action: onDelete)
        }
        .accessibilityElement(children: isEditing ? .contain : .ignore)
        .accessibilityLabel(isEditing ? "Rename chat" : session.name)
        .accessibilityAddTraits(isEditing ? [] : .isButton)
        .accessibilityAction { if !isEditing { onTap() } }
        .accessibilityAction(named: "Rename", onEdit)
        .accessibilityAction(named: "Delete", onDelete)
    }

    private func formatTimestamp(_ date: Date) -> String {
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .abbreviated
        return formatter.localizedString(for: date, relativeTo: Date())
    }
}

// MARK: - Empty State

struct EmptyChatState: View {
    var body: some View {
        ContentUnavailableView("No chats yet", systemImage: "bubble.left.and.bubble.right",
            description: Text("Start a chat to ask about your class readings."))
    }
}
