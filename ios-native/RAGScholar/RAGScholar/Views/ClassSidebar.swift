import SwiftUI

struct ClassSidebar: View {
    @EnvironmentObject private var classes: ClassManager
    @EnvironmentObject private var chats: ChatManager
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var search = ""
    @State private var renameTarget: ChatSession?
    @State private var deleteTarget: ChatSession?
    @State private var newName = ""
    @State private var actionError: String?

    let selectedID: String?
    let unfiled: Bool
    let isDrawer: Bool
    let navigate: (SidebarSelection) -> Void
    @AccessibilityFocusState private var headingFocused: Bool

    init(selectedID: String?, unfiled: Bool, isDrawer: Bool, navigate: @escaping (SidebarSelection) -> Void) {
        self.selectedID = selectedID
        self.unfiled = unfiled
        self.isDrawer = isDrawer
        self.navigate = navigate
    }

    private var query: String { search.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var visibleClasses: [UserClass] {
        classes.classes.filter { query.isEmpty || $0.name.localizedCaseInsensitiveContains(query) }
    }
    private var visibleChats: [ChatSession] {
        if query.isEmpty { return chats.history(for: selectedID) }
        return chats.sessions.filter { $0.name.localizedCaseInsensitiveContains(query) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Classes").font(.system(.largeTitle, design: .serif).weight(.medium))
                    .accessibilityAddTraits(.isHeader).accessibilityFocused($headingFocused)
                Spacer()
                if isDrawer {
                    Button(action: { navigate(.close) }) { Image(systemName: "xmark").frame(width: 44, height: 44) }
                        .accessibilityLabel("Close class list")
                }
            }
            .padding(.horizontal, 19).padding(.top, 8)

            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass").accessibilityHidden(true)
                TextField("Find a class or chat", text: $search)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .accessibilityLabel("Find a class or chat")
                if !search.isEmpty {
                    Button { search = "" } label: { Image(systemName: "xmark.circle.fill") }
                        .accessibilityLabel("Clear search")
                }
            }
            .font(.subheadline).foregroundStyle(.secondary)
            .padding(.horizontal, 12).frame(minHeight: 44)
            .background(.quaternary, in: RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 16).padding(.vertical, 8)

            List {
                Section {
                    Button(action: { navigate(.home) }) { Label("Home", systemImage: "house") }
                        .accessibilityIdentifier("sidebar-home")
                    Button(action: { navigate(.create) }) { Label("New class", systemImage: "plus") }
                        .accessibilityIdentifier("create-class")
                    ForEach(visibleClasses) { course in
                        HStack(spacing: 2) {
                            Button { navigate(.course(course)) } label: {
                                HStack(spacing: 11) {
                                    Image(systemName: course.kind == "project" ? "folder" : "book.closed")
                                        .foregroundStyle(themes.workspaceAccent(scheme))
                                    Text(course.name).foregroundStyle(.primary).multilineTextAlignment(.leading)
                                    Spacer(minLength: 0)
                                    if course.id == selectedID {
                                        Image(systemName: "checkmark").font(.caption.bold()).accessibilityHidden(true)
                                    }
                                }.frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(course.name)
                            .accessibilityAddTraits(course.id == selectedID ? .isSelected : [])
                            Menu {
                                Button("Add documents", systemImage: "doc.badge.plus") { navigate(.importReadings(course)) }
                                Button("Edit class", systemImage: "pencil") { navigate(.edit(course)) }
                            } label: {
                                Image(systemName: "ellipsis").frame(width: 44, height: 44)
                            }.accessibilityLabel("Options for " + course.name)
                        }
                        .listRowBackground(course.id == selectedID ? themes.workspaceAccent(scheme).opacity(0.12) : Color.clear)
                    }
                    if !chats.history(for: nil).isEmpty && query.isEmpty {
                        Button(action: { navigate(.unfiled) }) { Label("Unfiled chats", systemImage: "tray") }
                            .accessibilityAddTraits(unfiled ? .isSelected : [])
                    }
                }
                .listRowBackground(Color.clear)

                if !visibleChats.isEmpty {
                    Section(query.isEmpty ? "Recent chats" : "Matching chats") {
                        ForEach(visibleChats) { session in
                            Button {
                                navigate(.chat(session))
                            } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(session.name).lineLimit(typeSize.isAccessibilitySize ? nil : 2).foregroundStyle(.primary)
                                    if !query.isEmpty, let name = classes.classes.first(where: { $0.id == session.classId })?.name {
                                        Text(name).font(.caption).foregroundStyle(.secondary)
                                    }
                                }.frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .contextMenu { chatActions(session) }
                            .swipeActions(edge: .trailing, allowsFullSwipe: false) { chatActions(session) }
                            .accessibilityAction(named: "Rename") { beginRename(session) }
                            .accessibilityAction(named: "Delete") { deleteTarget = session }
                        }
                    }
                    .listRowBackground(Color.clear)
                }
                if !query.isEmpty && visibleClasses.isEmpty && visibleChats.isEmpty {
                    Text("No matching classes or chats").font(.subheadline).foregroundStyle(.secondary)
                }
                if let error = chats.historyError {
                    Section {
                        Text(error).font(.footnote).foregroundStyle(.secondary)
                        Button("Reload chats") { Task { await chats.refreshHistory() } }
                    }
                }
            }
            .listStyle(.sidebar).scrollContentBackground(.hidden)
            .environment(\.defaultMinListRowHeight, 44)
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await classes.fetchClasses(force: true); await chats.refreshHistory() }

            HStack {
                Button(action: { navigate(.settings) }) { Label("Settings", systemImage: "gearshape").frame(minHeight: 44) }
                Spacer()
                Menu {
                    Button("Study progress", systemImage: "trophy") { navigate(.progress) }
                    Button("Manage classes", systemImage: "folder.badge.gearshape") { navigate(.management) }
                } label: { Image(systemName: "ellipsis.circle").frame(width: 44, height: 44) }
                .accessibilityLabel("More options")
            }.padding(.horizontal, 18).padding(.vertical, 3)
        }
        .background { if !isDrawer { themes.workspacePaper(scheme).ignoresSafeArea() } }
        .onAppear { if isDrawer { headingFocused = true } }
        .alert("Rename chat", isPresented: Binding(get: { renameTarget != nil }, set: { if !$0 { renameTarget = nil } })) {
            TextField("Chat name", text: $newName)
            Button("Cancel", role: .cancel) {}
            Button("Save") {
                let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                guard let item = renameTarget, !name.isEmpty else { return }
                Task { do { try await chats.rename(item, to: name) } catch { actionError = error.localizedDescription } }
            }.disabled(newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .confirmationDialog("Delete this chat?", isPresented: Binding(get: { deleteTarget != nil }, set: { if !$0 { deleteTarget = nil } }),
                            titleVisibility: .visible, presenting: deleteTarget) { item in
            Button("Delete chat", role: .destructive) {
                Task { do { try await chats.delete(item) } catch { actionError = error.localizedDescription } }
            }
        } message: { Text($0.name) }
        .alert("Couldn’t update the chat", isPresented: Binding(get: { actionError != nil }, set: { if !$0 { actionError = nil } })) {
            Button("OK") {}
        } message: { Text(actionError ?? "") }
    }

    private func beginRename(_ item: ChatSession) { newName = item.name; renameTarget = item }
    @ViewBuilder private func chatActions(_ item: ChatSession) -> some View {
        Button("Rename", systemImage: "pencil") { beginRename(item) }
        Button("Delete", systemImage: "trash", role: .destructive) { deleteTarget = item }
    }
}

enum SidebarSelection {
    case course(UserClass), chat(ChatSession), edit(UserClass), importReadings(UserClass), unfiled, home, create, settings, progress, management, close
}
