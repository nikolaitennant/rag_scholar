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
    @State private var isSearchActive = false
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
                        .padding(.horizontal)
                        .onTapGesture { showRewardsPopup = true; HapticManager.shared.impact(.light) }
                        .accessibilityElement(children: .combine)
                        .accessibilityAddTraits(.isButton)
                        .accessibilityAction { showRewardsPopup = true }
                }

                // Recent Chats Section
                VStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Text("Recent Chats")
                            .font(.system(size: 22, weight: .bold))
                            .foregroundColor(colorScheme == .dark ? .white : .black)

                        Spacer()

                        GlassEffectContainer {
                            Button(action: {
                                openNewChat()
                                HapticManager.shared.impact(.light)
                            }) {
                                Image(systemName: "square.and.pencil")
                                    .font(.system(size: 16))
                                    .foregroundColor(colorScheme == .dark ? .white : .black)
                                    .padding(10)
                            }
                            .glassEffect(in: Circle())
                            .accessibilityLabel("Start a new chat")
                            .accessibilityIdentifier("home-new-chat")
                        }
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
        .toolbar {
            if isSearchActive {
                // Search mode - hide default items
                ToolbarItem(placement: .principal) {
                    HStack(spacing: 8) {
                        GlassEffectContainer {
                            HStack(spacing: 0) {
                                Image(systemName: "magnifyingglass")
                                    .font(.system(size: 16, weight: .medium))
                                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                                    .padding(.leading, 16)

                                TextField("Search chats...", text: $searchText)
                                    .textFieldStyle(.plain)
                                    .font(.system(size: 17, weight: .regular))
                                    .foregroundColor(colorScheme == .dark ? .white : .black)
                                    .tint(themeManager.workspaceAccent(colorScheme))
                                    .padding(.horizontal, 12)

                                if !searchText.isEmpty {
                                    Button {
                                        searchText = ""
                                    } label: {
                                        Image(systemName: "xmark.circle.fill")
                                            .font(.system(size: 16))
                                            .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                                    }
                                    .padding(.trailing, 16)
                                } else {
                                    Spacer()
                                        .frame(width: 16)
                                }
                            }
                            .padding(.vertical, 10)
                            .glassEffect(in: Capsule())
                        }
                        .frame(minWidth: 0, maxWidth: .infinity)
                    }
                }

                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        withAnimation {
                            isSearchActive = false
                            searchText = ""
                        }
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16))
                            .foregroundColor(colorScheme == .dark ? .white : .black)
                    }
                }
            } else {
                // Normal mode - class dropdown, search icon, settings
                ToolbarItem(placement: .topBarLeading) {
                    Button(action: openClasses) {
                        if typeSize.isAccessibilitySize {
                            Image(systemName: "folder")
                        } else {
                            HStack(spacing: 4) {
                                Text(classManager.activeClass?.name ?? "Select Class").lineLimit(1)
                                Image(systemName: "chevron.down")
                            }
                            .frame(maxWidth: 180, alignment: .leading)
                            .fixedSize(horizontal: true, vertical: false)
                        }
                    }
                    .accessibilityLabel("Switch class, " + (classManager.activeClass?.name ?? "Classes"))
                    .accessibilityIdentifier("class-switcher")
                }

                ToolbarItem(placement: .topBarTrailing) {
                    Button("Search", systemImage: "magnifyingglass") {
                        withAnimation { isSearchActive = true }
                    }.labelStyle(.iconOnly)
                }

                ToolbarItem(placement: .topBarTrailing) {
                    Button("Settings", systemImage: "gearshape") { showSettings = true }
                        .labelStyle(.iconOnly)
                }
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
    @ObservedObject private var themeManager = ThemeManager.shared
    let stats: UserStats
    let nextAchievement: String?
    @Environment(\.colorScheme) var colorScheme

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            // Header with title and star/points in top right
            HStack {
                Text("Learning Progress")
                    .font(.system(size: 17, weight: .semibold, design: .default))
                    .foregroundColor(colorScheme == .dark ? .white : .black)

                Spacer()

                HStack(spacing: 6) {
                    HStack(spacing: 4) {
                        Image(systemName: "star.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundColor(.yellow)
                            .shadow(color: .yellow.opacity(0.6), radius: 4, x: 0, y: 0) // Yellow glow

                        Text("\(stats.totalPoints) pts")
                            .font(.system(size: 15, weight: .semibold, design: .default))
                            .foregroundColor(colorScheme == .dark ? .white : .black)
                    }

                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(colorScheme == .dark ? .white.opacity(0.5) : .black.opacity(0.4))
                }
            }
            
            // Next achievement and progress
            VStack(alignment: .leading, spacing: 8) {
                // Next achievement line with achievements unlocked on far right
                HStack {
                    if let nextAchievement {
                        Text("Next: \(nextAchievement)").font(.subheadline).foregroundStyle(.secondary)
                    } else if stats.totalAchievements > 0 && stats.achievementsUnlocked == stats.totalAchievements {
                        Text("All earned").font(.subheadline).foregroundStyle(.secondary)
                    }

                    Spacer()

                    Text("\(stats.achievementsUnlocked)/\(stats.totalAchievements) achievements")
                        .font(.system(size: 14, weight: .regular, design: .default))
                        .foregroundColor(colorScheme == .dark ? .white.opacity(0.65) : .black.opacity(0.6))
                }

                // Progress Bar - shows total points out of all possible points
                GeometryReader { geometry in
                    ZStack(alignment: .leading) {
                        // Track
                        RoundedRectangle(cornerRadius: 3)
                            .fill(Color(red: 0.16, green: 0.16, blue: 0.18)) // #2A2A2D
                            .frame(height: 6)

                        // Progress Fill - blueish to purple gradient based on total points
                        RoundedRectangle(cornerRadius: 3)
                            .fill(
                                LinearGradient(
                                    colors: themeManager.selectedTheme.map { [$0.accent(colorScheme).opacity(0.75), $0.accent(colorScheme)] }
                                        ?? [Color(red: 0.3, green: 0.6, blue: 1), Color(red: 0.6, green: 0.4, blue: 1)],
                                    startPoint: .leading,
                                    endPoint: .trailing
                                )
                            )
                            .frame(width: geometry.size.width * stats.progressToTotalPoints, height: 6)
                            .animation(.easeInOut(duration: 0.3), value: stats.progressToTotalPoints)
                    }
                }
                .frame(height: 6)
            }
        }
        .padding(20)
        .background(themeManager.selectedTheme?.paper(colorScheme) ?? (colorScheme == .dark ? Color(red: 0.11, green: 0.11, blue: 0.12) : .white))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color.white.opacity(0.1), lineWidth: 1) // Light grey faint border
        )
        .shadow(color: .black.opacity(0.3), radius: 8, x: 0, y: 4) // Depth effect - outer shadow
        .shadow(color: .white.opacity(0.02), radius: 1, x: 0, y: -1) // Depth effect - inner highlight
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
    @Environment(\.colorScheme) var colorScheme

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "bubble.left.fill")
                .font(.title3)
                .foregroundColor(.purple.opacity(0.8))

            if isEditing {
                TextField("Chat name", text: $editedName)
                    .font(.system(size: 16, weight: .medium))
                    .foregroundColor(colorScheme == .dark ? .white : .black)
                    .onSubmit {
                        onSaveEdit()
                    }
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name)
                        .font(.system(size: 16, weight: .medium))
                        .foregroundColor(colorScheme == .dark ? .white : .black)
                        .lineLimit(1)

                    HStack(spacing: 12) {
                        if let count = session.messageCount {
                            Label("\(count)", systemImage: "message")
                        }

                        if let updatedAt = Date.studyTimestamp(session.updatedAt) {
                            Text(formatTimestamp(updatedAt))
                        }
                    }
                    .font(.system(size: 13))
                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                }
            }

            Spacer()

            if !isEditing {
                Image(systemName: "chevron.right")
                    .font(.system(size: 14))
                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.3) : .black.opacity(0.25))
            }
        }
        .padding(16)
        .background(
            RoundedRectangle(cornerRadius: 16)
                .fill(colorScheme == .dark ? Color.white.opacity(0.05) : Color.black.opacity(0.03))
        )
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
    @Environment(\.colorScheme) var colorScheme

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "bubble.left.and.bubble.right")
                .font(.system(size: 48))
                .foregroundColor(colorScheme == .dark ? .white.opacity(0.3) : .black.opacity(0.25))

            Text("No chats yet")
                .font(.system(size: 18, weight: .medium))
                .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))

            Text("Start a new chat to begin learning")
                .font(.system(size: 14))
                .foregroundColor(colorScheme == .dark ? .white.opacity(0.4) : .black.opacity(0.35))
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 100)
        .padding(.bottom, 40)
    }
}
