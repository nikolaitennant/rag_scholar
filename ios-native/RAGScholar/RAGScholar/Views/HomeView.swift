//
//  HomeView.swift
//  RAGScholar
//
//  Home screen with greeting, learning progress, and recent chats
//

import SwiftUI
import FirebaseAuth

struct HomeView: View {
    @EnvironmentObject private var themeManager: ThemeManager
    @EnvironmentObject var classManager: ClassManager
    @EnvironmentObject var chatManager: ChatManager
    @EnvironmentObject var rewardsManager: RewardsManager
    let sidebarVisible: Bool
    let supportsChatSwipe: Bool
    let openClasses: () -> Void
    let createClass: () -> Void
    let openCurrentChat: () -> Void
    let openNewChat: () -> Void
    let openChat: (ChatSession) -> Void
    @EnvironmentObject var authManager: AuthenticationManager

    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var isEditingSession: ChatSession?
    @State private var editedSessionName: String = ""
    @State private var deleting: ChatSession?
    @State private var problem: String?
    @AppStorage("userTimezone") private var timeZone = ""
    @State private var showSettings = false
    @State private var showRewardsPopup = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                VStack(alignment: .leading, spacing: 16) {
                    if let theme = themeManager.selectedTheme {
                        ThemeArtwork(theme: theme, course: classManager.activeClass, ratio: 2.85)
                            .clipShape(.rect(cornerRadius: 16))
                    }
                    if !sidebarVisible, typeSize.isAccessibilitySize, let course = classManager.activeClass {
                        // The compact toolbar switches to a symbol at accessibility text sizes.
                        Text(course.name).font(.headline).foregroundStyle(.secondary)
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(greetingTextWithUsername)
                            .font(.largeTitle.weight(.semibold)).layoutPriority(1)
                            .accessibilityAddTraits(.isHeader)
                            .accessibilityIdentifier("home-greeting")
                        GreetingHeart(colour: themeManager.selectedTheme?.id == "classic" ? .purple : themeManager.workspaceAccent)
                    }
                    if let course = classManager.activeClass {
                        HomeChatEntry(thread: chatManager.active, course: course, supportsSwipe: supportsChatSwipe, open: openCurrentChat)
                    } else if classManager.isLoading {
                        ProgressView("Opening classes")
                    } else if let error = classManager.error {
                        Text(error).font(.callout).foregroundStyle(.secondary)
                        Button("Reload classes") { Task { await classManager.fetchClasses(force: true) } }
                    } else {
                        Button {
                            if classManager.classes.isEmpty { createClass() } else { openClasses() }
                        } label: {
                            Label(classManager.classes.isEmpty ? "Create your first class" : "Choose a class",
                                  systemImage: "folder.badge.plus").frame(minHeight: 32)
                        }
                        .buttonStyle(.glassProminent)
                    }
                }

                if let stats = rewardsManager.userStats {
                    Button {
                        showRewardsPopup = true
                        HapticManager.shared.impact(.light)
                    } label: {
                        LearningProgressCard(stats: stats, next: rewardsManager.lockedAchievements.first?.name,
                                             theme: themeManager.selectedTheme)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("learning-progress")
                }

                if classManager.activeClass != nil && !sidebarVisible {
                    recentChats
                }
            }
            .frame(maxWidth: 700, alignment: .leading)
            .padding(.horizontal, 20).padding(.vertical, 14)
            .frame(maxWidth: .infinity)
        }
        .background(themeManager.workspacePaper.ignoresSafeArea())
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if !sidebarVisible, let course = classManager.activeClass {
                ToolbarItem(placement: .topBarLeading) {
                    ClassSwitcherButton(title: course.name, symbolOnly: typeSize.isAccessibilitySize, action: openClasses)
                }
            } else if !sidebarVisible && !chatManager.history(for: nil).isEmpty {
                ToolbarItem(placement: .topBarLeading) {
                    ClassSwitcherButton(title: "Chats", action: openClasses)
                }
            }
            if sidebarVisible && classManager.activeClass != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("New chat", systemImage: "square.and.pencil", action: openNewChat)
                        .labelStyle(.iconOnly).accessibilityIdentifier("home-new-chat")
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button("Settings", systemImage: "gearshape") { showSettings = true }
                    .labelStyle(.iconOnly).tint(Color(uiColor: .label))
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

    @ViewBuilder private var recentChats: some View {
        let recent = chatManager.history(for: classManager.activeClass?.id).prefix(3)
        if let error = chatManager.historyError, recent.isEmpty {
            VStack(alignment: .leading) {
                Text(error).font(.callout).foregroundStyle(.secondary)
                Button("Reload chats") { Task { await chatManager.refreshHistory() } }
            }
        } else if !recent.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                let heading = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout())
                heading {
                    Text("Recent chats").font(.headline).accessibilityAddTraits(.isHeader)
                    if !typeSize.isAccessibilitySize { Spacer() }
                    Button("New chat", systemImage: "square.and.pencil", action: openNewChat)
                        .font(.subheadline.weight(.medium)).frame(minHeight: 44)
                        .accessibilityLabel("Start a new chat").accessibilityIdentifier("home-new-chat")
                }
                ForEach(recent) { session in
                    Divider()
                    ChatListItem(session: session, isEditing: isEditingSession?.id == session.id,
                        editedName: $editedSessionName, onTap: { openChat(session) },
                        onEdit: { isEditingSession = session; editedSessionName = session.name },
                        onSaveEdit: {
                            let name = editedSessionName.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !name.isEmpty else { return }
                            Task {
                                do { try await chatManager.rename(session, to: name); isEditingSession = nil }
                                catch { problem = error.localizedDescription }
                            }
                        }, onDelete: { deleting = session })
                }
                Divider()
            }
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
        if let name = authManager.user?.displayName?.split(whereSeparator: { $0.isWhitespace }).first {
            return String(name)
        } else if let email = authManager.user?.email {
            return email.split(separator: "@").first.map(String.init)
        }
        return nil
    }
}

private struct GreetingHeart: View {
    let colour: Color
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase

    @ViewBuilder var body: some View {
        let heart = Image(systemName: "heart").font(.title3.weight(.medium))
            .foregroundStyle(colour).accessibilityHidden(true)
        if reduceMotion || phase != .active {
            heart
        } else {
            heart.keyframeAnimator(initialValue: CGFloat(1), repeating: true) { icon, scale in
                icon.scaleEffect(scale)
            } keyframes: { _ in
                CubicKeyframe(1.14, duration: 0.14)
                CubicKeyframe(1.0, duration: 0.18)
                CubicKeyframe(1.08, duration: 0.13)
                CubicKeyframe(1.0, duration: 0.25)
                LinearKeyframe(1.0, duration: 1.5)
            }
        }
    }
}

private struct LearningProgressCard: View {
    let stats: UserStats
    let next: String?
    let theme: StudyTheme?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 8))
        let accent = theme?.accent ?? .accentColor
        VStack(alignment: .leading, spacing: 10) {
            row {
                Text("Learning progress").font(.headline)
                if !typeSize.isAccessibilitySize { Spacer(minLength: 2) }
                Label("\(stats.totalPoints) pts", systemImage: "star.fill")
                    .font(.subheadline.weight(.semibold)).foregroundStyle(accent)
                Image(systemName: "chevron.forward").font(.caption2.bold())
                    .foregroundStyle(.secondary).accessibilityHidden(true)
            }
            row {
                if let next { Text("Next · " + next) }
                else if stats.totalAchievements > 0 && stats.achievementsUnlocked == stats.totalAchievements { Text("All earned") }
                if !typeSize.isAccessibilitySize { Spacer(minLength: 2) }
                Text("\(stats.achievementsUnlocked) of \(stats.totalAchievements) achievements")
            }
            .font(.subheadline).foregroundStyle(.secondary)
            GeometryReader { bounds in
                let fraction = min(1, max(0, stats.progressToTotalPoints))
                Capsule().fill(.quaternary).overlay(alignment: .leading) {
                    Capsule().fill(LinearGradient(colors: [theme?.id == "classic" ? .indigo : accent, accent],
                                                  startPoint: .leading, endPoint: .trailing))
                        .frame(width: bounds.size.width * fraction)
                }
            }
            .frame(height: 6).accessibilityHidden(true)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme?.surface ?? Color(uiColor: .secondarySystemBackground), in: .rect(cornerRadius: 18))
        .contentShape(.rect(cornerRadius: 18)).accessibilityElement(children: .combine)
    }
}

private struct HomeChatEntry: View {
    @ObservedObject var thread: StudyConversation
    let course: UserClass
    let supportsSwipe: Bool
    let open: () -> Void
    @Environment(\.layoutDirection) private var direction
    @Environment(\.dynamicTypeSize) private var typeSize

    @Environment(\.colorSchemeContrast) private var contrast

    private var title: String {
        guard thread.classID == course.id else { return "Ask a question" }
        if !thread.draft.isEmpty { return "Continue writing" }
        return thread.sessionID == nil ? "Ask a question" : "Continue chat"
    }

    var body: some View {
        Button(action: open) {
            HStack(spacing: 14) {
                if !typeSize.isAccessibilitySize {
                    Image(systemName: "bubble.left.and.text.bubble.right")
                        .font(.title2.weight(.medium)).foregroundStyle(.tint).accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.title3.weight(.semibold)).foregroundStyle(Color(uiColor: .label))
                    if supportsSwipe {
                        Text(direction == .leftToRight ? "Tap or swipe left" : "Tap or swipe right")
                            .font(.subheadline)
                            .foregroundStyle(Color(uiColor: .label).opacity(contrast == .increased ? 0.85 : 0.68))
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !typeSize.isAccessibilitySize {
                    Image(systemName: "chevron.forward").font(.subheadline.bold()).foregroundStyle(Color(uiColor: .secondaryLabel)).accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 17).padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect(cornerRadius: 20))
            .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 20))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityHint("Opens the conversation in " + course.name)
        .accessibilityIdentifier("home-open-chat")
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
            Image(systemName: "bubble.left").font(.title3).foregroundStyle(.secondary).accessibilityHidden(true)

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
        .padding(.horizontal, 4).padding(.vertical, 12)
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
