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
    @State private var drawerTranslation: CGFloat = 0
    @State private var wideVisibility: NavigationSplitViewVisibility = .all
    @State private var chatOpen = false
    @State private var focusComposer: UUID?
    @State private var sheet: WorkspaceSheet?
    @State private var importing = false
    @State private var showingUnfiled = false
    @AccessibilityFocusState private var classButtonFocused: Bool

    private var course: UserClass? { showingUnfiled ? nil : classes.activeClass }
    private var classTitle: String { course?.name ?? (showingUnfiled ? "Unfiled chats" : "Classes") }

    var body: some View {
        GeometryReader { geometry in
            if widthClass == .regular && geometry.size.width >= 720 {
                tabs(wide: true)
            } else {
                compactWorkspace(width: geometry.size.width)
            }
        }
        .tint(themes.workspaceAccent)
        .sheet(item: $sheet) { destination in
            switch destination {
            case .create:
                ClassDetailsForm { select($0) }
            case .edit(let item):
                ClassDetailsForm(editing: item) { _ in }
            case .management:
                NavigationStack {
                    ClassesView { select($0); sheet = nil }
                }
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
            if course == nil && !showingUnfiled { chatOpen = false }
        }
        .onChange(of: widthClass) { _, _ in drawerOpen = false; drawerTranslation = 0 }
    }

    private func compactWorkspace(width: CGFloat) -> some View {
        let panelWidth = min(350, width - 48)
        let travel = panelWidth + 12
        let position = min(travel, max(0, (drawerOpen ? travel : 0) + drawerTranslation))
        let leading: CGFloat = direction == .leftToRight ? 1 : -1
        return ZStack(alignment: .leading) {
            tabs(wide: false)
                .allowsHitTesting(!drawerOpen)
                .accessibilityElement(children: drawerOpen ? .ignore : .contain)
                .accessibilityHidden(drawerOpen)
            Color.black.opacity((scheme == .dark ? 0.25 : 0.14) * position / travel)
                .ignoresSafeArea().onTapGesture { closeDrawer() }
                .allowsHitTesting(drawerOpen).accessibilityHidden(true)
            if drawerOpen || position > 0 {
                sidebar(compact: true)
                    .frame(width: panelWidth)
                    .background {
                        if reduceTransparency {
                            RoundedRectangle(cornerRadius: 30).fill(Color(uiColor: .systemBackground))
                        } else {
                            Color.clear.glassEffect(.regular, in: .rect(cornerRadius: 30))
                        }
                    }
                    .padding(.leading, 8).padding(.vertical, 6)
                    .offset(x: (position - travel) * leading)
                    .opacity(reduceMotion && !drawerOpen ? 0 : 1)
                    .allowsHitTesting(drawerOpen)
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("class-drawer")
                    .accessibilityAddTraits(.isModal)
                    .accessibilityHidden(!drawerOpen)
                    .accessibilityAction(.escape) { closeDrawer() }
                    .transition(reduceMotion ? .opacity : .move(edge: .leading))
            }
        }
        .contentShape(Rectangle())
        .gesture(WorkspaceSwipe(drawerOpen: drawerOpen, inChat: tab == .home && chatOpen,
            canOpenChat: tab == .home && course != nil, direction: direction, width: width,
            dragDrawer: { distance in
                if !reduceMotion { drawerTranslation = distance }
            }, finish: { intent in
                switch intent {
                case .openClasses: openDrawer()
                case .closeClasses: closeDrawer()
                case .enterChat: enterClassChat()
                case .goHome: chatOpen = false
                case nil:
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.18)) { drawerTranslation = 0 }
                }
            }))
    }

    private func tabs(wide: Bool) -> some View {
        TabView(selection: $tab) {
            Tab("Home", systemImage: "house", value: WorkspaceTab.home) {
                tabContent(wide: wide) {
                    NavigationStack {
                        HomeView(sidebarVisible: wide && wideVisibility != .detailOnly, supportsChatSwipe: !wide,
                            openClasses: { toggleSidebar(wide: wide) },
                            createClass: { present(.create) }, openCurrentChat: enterClassChat,
                            openNewChat: startNewChat, openChat: open)
                        .navigationDestination(isPresented: $chatOpen) { workspace(wide: wide) }
                    }
                }
            }
            Tab("Library", systemImage: "books.vertical", value: WorkspaceTab.library) {
                tabContent(wide: wide) {
                    NavigationStack {
                        DocumentsView(course: classes.activeClass, sidebarVisible: wide && wideVisibility != .detailOnly, openClasses: { toggleSidebar(wide: wide) })
                    }
                }
            }
        }
        .tabViewStyle(.tabBarOnly)
        .onChange(of: chatOpen) { _, open in
            if !open && showingUnfiled {
                showingUnfiled = false
                chats.showClass(classes.activeClass?.id)
            }
        }
    }

    @ViewBuilder
    private func tabContent<Detail: View>(wide: Bool, @ViewBuilder detail: () -> Detail) -> some View {
        if wide {
            NavigationSplitView(columnVisibility: $wideVisibility) {
                sidebar(compact: false).navigationSplitViewColumnWidth(min: 240, ideal: 290, max: 340)
            } detail: {
                detail()
            }
            .navigationSplitViewStyle(.balanced)
        } else {
            detail()
        }
    }

    private func enterClassChat() {
        guard let course else { return }
        if chats.active.classID != course.id { chats.showClass(course.id) }
        if chats.active.sessionID == nil { focusComposer = chats.active.id }
        openConversation()
    }

    private func startNewChat() {
        guard let course else { present(.create); return }
        chats.newChat(in: course.id)
        focusComposer = chats.active.id
        openConversation()
    }

    private func openConversation() {
        tab = .home
        chatOpen = true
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
        openConversation()
    }

    private func workspace(wide: Bool) -> some View {
        Group {
            if course != nil || showingUnfiled {
                if chats.active.classID == course?.id {
                    ChatView(thread: chats.active, course: course, focusRequest: $focusComposer,
                        addDocuments: { importing = true }, openLibrary: { tab = .library })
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
        .background(themes.workspacePaper)
        .navigationBarTitleDisplayMode(.inline)
        .navigationBarBackButtonHidden(!wide)
        .toolbar {
            if !wide {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Back", systemImage: "chevron.backward") { chatOpen = false }
                        .labelStyle(.iconOnly).accessibilityHint("Returns to Home")
                }
            }
            ToolbarItem(placement: .principal) {
                if wide && wideVisibility != .detailOnly {
                    Text(classTitle).font(.headline)
                } else {
                    ClassSwitcherButton(title: classTitle, action: { toggleSidebar(wide: wide) })
                        .accessibilityFocused($classButtonFocused)
                }
            }
            if course != nil {
                ToolbarItem(placement: .topBarTrailing) {
                    NewConversationButton(thread: chats.active, start: startNewChat)
                }
            }
        }
    }

    private func sidebar(compact: Bool) -> some View {
        ClassSidebar(selectedID: course?.id, unfiled: showingUnfiled, isDrawer: compact) { destination in
            switch destination {
            case .course(let item): select(item)
            case .chat(let session): open(session)
            case .unfiled:
                showingUnfiled = true
                chats.showClass(nil)
                closeDrawer()
                openConversation()
            case .create: present(.create)
            case .edit(let item): present(.edit(item))
            case .importReadings(let item):
                select(item)
                importing = true
            case .management: present(.management)
            case .close: closeDrawer()
            }
        }
    }

    private func select(_ item: UserClass) {
        showingUnfiled = false
        classes.selectClass(item)
        chats.showClass(item.id)
        closeDrawer()
    }

    private func present(_ item: WorkspaceSheet) {
        closeDrawer()
        sheet = item
    }

    private func toggleSidebar(wide: Bool) {
        if wide {
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { wideVisibility = wideVisibility == .detailOnly ? .all : .detailOnly }
        } else if drawerOpen {
            closeDrawer()
        } else {
            openDrawer()
        }
    }

    private func openDrawer() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.26, extraBounce: 0)) { drawerOpen = true; drawerTranslation = 0 }
    }

    private func closeDrawer() {
        guard drawerOpen else { return }
        withAnimation(reduceMotion ? nil : .snappy(duration: 0.23, extraBounce: 0)) { drawerOpen = false; drawerTranslation = 0 }
        classButtonFocused = true
    }

}

struct ClassSwitcherButton: View {
    let title: String
    var symbolOnly = false
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        Button(action: action) {
            if symbolOnly || typeSize.isAccessibilitySize {
                Image(systemName: "sidebar.leading")
            } else {
                HStack(spacing: 6) {
                    Text(title).font(.headline).lineLimit(1)
                    Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                }
            }
        }
        .foregroundStyle(.primary)
        .accessibilityLabel("Switch class, " + title)
        .accessibilityIdentifier("class-switcher")
    }
}

private enum WorkspaceTab: Hashable {
    case home, library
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
    case create, edit(UserClass), management
    var id: String {
        switch self {
        case .edit(let course): return "edit-" + course.id
        case .create: return "create"
        case .management: return "management"
        }
    }
}
