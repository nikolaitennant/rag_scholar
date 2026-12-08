import SwiftUI
import FirebaseAuth

struct ClassWorkspaceView: View {
    @EnvironmentObject private var classes: ClassManager
    @EnvironmentObject private var chats: ChatManager
    @EnvironmentObject private var auth: AuthenticationManager
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.colorScheme) private var scheme
    @Environment(\.horizontalSizeClass) private var widthClass
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.layoutDirection) private var direction
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var tab: WorkspaceTab = .home
    @State private var drawerOpen = false
    @State private var wideSidebarVisible = true
    @State private var sheet: WorkspaceSheet?
    @State private var importing = false
    @State private var showingUnfiled = false
    @AccessibilityFocusState private var classButtonFocused: Bool

    private var course: UserClass? { showingUnfiled ? nil : classes.activeClass }
    private var classTitle: String { course?.name ?? (showingUnfiled ? "Unfiled chats" : "Classes") }

    var body: some View {
        GeometryReader { geometry in
            if widthClass == .regular && geometry.size.width >= 720 {
                HStack(spacing: 0) {
                    if wideSidebarVisible && tab != .classes {
                        sidebar.frame(width: min(300, geometry.size.width * 0.32))
                            .transition(reduceMotion ? .opacity : .move(edge: .leading))
                        Divider()
                    }
                    tabs(wide: true)
                }
            } else {
                ZStack(alignment: .leading) {
                    tabs(wide: false)
                        .allowsHitTesting(!drawerOpen)
                        .accessibilityElement(children: drawerOpen ? .ignore : .contain)
                        .accessibilityHidden(drawerOpen)
                    if !drawerOpen && tab != .classes {
                        // Reserve the edge so opening the drawer can't also activate the control under a finger.
                        Color.clear.frame(width: 20)
                            .contentShape(Rectangle())
                            .padding(.vertical, 52)
                            .accessibilityHidden(true)
                    }
                    if drawerOpen {
                        Color.black.opacity(0.24).ignoresSafeArea()
                            .onTapGesture { closeDrawer() }
                            .accessibilityHidden(true)
                        sidebar
                            .frame(width: min(350, geometry.size.width * 0.86))
                            .background {
                                if reduceTransparency {
                                    RoundedRectangle(cornerRadius: 28).fill(themes.workspacePaper(scheme))
                                } else {
                                    Color.clear.glassEffect(.regular, in: .rect(cornerRadius: 28))
                                }
                            }
                            .padding(.leading, 8)
                            .padding(.vertical, 4)
                            .transition(reduceMotion ? .opacity : .move(edge: .leading))
                            .accessibilityElement(children: .contain)
                            .accessibilityIdentifier("class-drawer")
                            .accessibilityAddTraits(.isModal)
                            .accessibilityAction(.escape) { closeDrawer() }
                    }
                }
                .simultaneousGesture(edgeSwipe(width: geometry.size.width))
            }
        }
        .tint(themes.workspaceAccent(scheme))
        .sheet(item: $sheet) { destination in
            switch destination {
            case .documents:
                NavigationStack { DocumentsView(course: course) }
            case .create:
                ClassDetailsForm { select($0) }
            case .edit(let item):
                ClassDetailsForm(editing: item) { _ in }
            case .management:
                NavigationStack {
                    ClassesView { select($0); sheet = nil }
                }
            case .settings:
                SettingsView()
            case .progress:
                RewardsPopupView()
            }
        }
        .modifier(ClassReadingImporter(isPresented: $importing, course: course))
        .task(id: auth.user?.uid) {
            chats.selectAccount(auth.user?.uid)
            chats.showClass(course?.id)
            await chats.refreshHistory()
        }
        .onChange(of: classes.activeClass?.id) { _, _ in
            if !showingUnfiled { chats.showClass(course?.id) }
            if course == nil && !showingUnfiled && tab == .chat { tab = .home }
        }
        .onChange(of: widthClass) { _, _ in drawerOpen = false }
    }

    private func tabs(wide: Bool) -> some View {
        TabView(selection: $tab) {
            NavigationStack {
                HomeView(openClasses: { toggleSidebar(wide: wide) },
                    createClass: { present(.create) }, addReadings: { importing = true },
                    openNewChat: {
                        guard let course else { present(.create); return }
                        chats.newChat(in: course.id)
                        navigate(to: .chat)
                    }, openChat: open)
            }
            .tabItem { Label("Home", systemImage: "house.fill") }.tag(WorkspaceTab.home)

            NavigationStack { DocumentsView(course: course, isTab: true) }
                .tabItem { Label("Docs", systemImage: "doc.fill") }.tag(WorkspaceTab.documents)

            sidebar
                .tabItem { Label("Classes", systemImage: "folder.fill") }.tag(WorkspaceTab.classes)

            NavigationStack { workspace(wide: wide).toolbar(.hidden, for: .tabBar) }
                .toolbar(.hidden, for: .tabBar)
                .tabItem { Label("Chat", systemImage: "message.fill") }.tag(WorkspaceTab.chat)
        }
        .tabViewStyle(.tabBarOnly)
        .onChange(of: tab) { _, selected in
            if selected == .home && showingUnfiled {
                showingUnfiled = false
                chats.showClass(classes.activeClass?.id)
            }
        }
    }

    private func navigate(to destination: WorkspaceTab) {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { tab = destination }
    }

    private func open(_ session: ChatSession) {
        if let target = classes.classes.first(where: { $0.id == session.classId }) {
            if showingUnfiled || target.id != course?.id { select(target) }
        } else if session.classId == nil {
            showingUnfiled = true
        } else {
            Task { await chats.refreshHistory() }
            return
        }
        chats.open(session)
        closeDrawer()
        navigate(to: .chat)
    }

    private func workspace(wide: Bool) -> some View {
        Group {
            if course != nil || showingUnfiled {
                if chats.active.classID == course?.id {
                    ChatView(thread: chats.active, course: course, showRecentChats: !wide || !wideSidebarVisible,
                        addDocuments: { importing = true },
                        openSession: { chats.open($0) })
                        .id(chats.active.id)
                } else {
                    ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else if classes.isLoading {
                ProgressView("Opening classes").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = classes.error {
                ContentUnavailableView {
                    Label("Couldn’t open your classes", systemImage: "wifi.exclamationmark")
                } description: { Text(error) } actions: {
                    Button("Try again") { Task { await classes.fetchClasses(force: true) } }
                }
            } else {
                ContentUnavailableView {
                    Label("Your first class", systemImage: "books.vertical")
                } description: { Text("Keep the readings and conversations for one course together.") } actions: {
                    Button("Create a class") { sheet = .create }.buttonStyle(.borderedProminent)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(themes.workspacePaper(scheme))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Back to Home", systemImage: "chevron.backward") { navigate(to: .home) }
                    .labelStyle(.iconOnly)
                    .accessibilityIdentifier("back-home")
            }
            ToolbarItem(placement: .principal) {
                Button(action: { toggleSidebar(wide: wide) }) {
                    ClassSwitcherLabel(title: classTitle)
                }
                .foregroundStyle(.primary)
                .accessibilityLabel("Switch class, " + classTitle)
                .accessibilityIdentifier("class-switcher")
                .accessibilityFocused($classButtonFocused)
            }
            if course != nil || showingUnfiled {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button("Documents", systemImage: "books.vertical") { sheet = .documents }
                        .labelStyle(.iconOnly)
                        .accessibilityIdentifier("class-documents")
                    if course != nil {
                        NewConversationButton(thread: chats.active) { chats.newChat(in: course?.id) }
                    }
                }
            }
        }
    }

    private var sidebar: some View {
        ClassSidebar(selectedID: course?.id, unfiled: showingUnfiled, isDrawer: drawerOpen) { destination in
            switch destination {
            case .course(let item): select(item)
            case .home: closeDrawer(); navigate(to: .home)
            case .chat(let session): open(session)
            case .unfiled:
                showingUnfiled = true
                chats.showClass(nil)
                closeDrawer()
                navigate(to: .chat)
            case .create: present(.create)
            case .edit(let item): present(.edit(item))
            case .importReadings(let item):
                select(item)
                importing = true
            case .management: present(.management)
            case .settings: present(.settings)
            case .progress: present(.progress)
            case .close: closeDrawer()
            }
        }
    }

    private func select(_ item: UserClass) {
        showingUnfiled = false
        classes.selectClass(item)
        if tab == .classes { navigate(to: .home) }
        chats.showClass(item.id)
        closeDrawer()
    }

    private func present(_ item: WorkspaceSheet) {
        closeDrawer()
        sheet = item
    }

    private func toggleSidebar(wide: Bool) {
        if wide {
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { wideSidebarVisible.toggle() }
        } else if drawerOpen {
            closeDrawer()
        } else {
            openDrawer()
        }
    }

    private func openDrawer() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.24)) { drawerOpen = true }
    }

    private func closeDrawer() {
        guard drawerOpen else { return }
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.20)) { drawerOpen = false }
        classButtonFocused = true
    }

    private func edgeSwipe(width: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 28).onEnded { drag in
            let sign: CGFloat = direction == .leftToRight ? 1 : -1
            let distance = drag.translation.width * sign
            let start = sign == 1 ? drag.startLocation.x : width - drag.startLocation.x
            guard abs(distance) > 65, abs(distance) > abs(drag.translation.height) * 1.8 else { return }
            if drawerOpen {
                if distance < 0 { closeDrawer() }
            } else if start < 28 && distance > 0 && tab != .classes {
                openDrawer()
            } else if tab == .home && distance < -95, course != nil {
                navigate(to: .chat)
            } else if tab == .chat && distance > 95 {
                navigate(to: .home)
            }
        }
    }
}

struct ClassSwitcherLabel: View {
    let title: String
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize {
            Image(systemName: "sidebar.leading")
        } else {
            HStack(spacing: 4) {
                Text(title).font(.headline).lineLimit(1)
                Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).accessibilityHidden(true)
            }
        }
    }
}

private enum WorkspaceTab: Hashable {
    case home, documents, classes, chat
}

private struct NewConversationButton: View {
    @ObservedObject var thread: StudyConversation
    let start: () -> Void

    var body: some View {
        if thread.sessionID != nil {
            Button("New chat", systemImage: "square.and.pencil", action: start)
                .labelStyle(.iconOnly)
            .accessibilityIdentifier("new-chat")
        }
    }
}

private enum WorkspaceSheet: Identifiable {
    case documents, create, edit(UserClass), management, settings, progress
    var id: String {
        switch self {
        case .documents: return "documents"
        case .edit(let course): return "edit-" + course.id
        case .create: return "create"
        case .management: return "management"
        case .settings: return "settings"
        case .progress: return "progress"
        }
    }
}
