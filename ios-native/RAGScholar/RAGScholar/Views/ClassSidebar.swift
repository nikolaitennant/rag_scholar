import SwiftUI

struct ClassSidebar: View {
    @EnvironmentObject private var classes: ClassManager
    @EnvironmentObject private var chats: ChatManager
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var search = ""
    @State private var searching = false
    @FocusState private var searchFocused: Bool
    @State private var renameTarget: ChatSession?
    @State private var deleteTarget: ChatSession?
    @State private var newName = ""
    @State private var actionError: String?

    let selectedID: String?
    let unfiled: Bool
    let isDrawer: Bool
    let navigate: (SidebarSelection) -> Void
    @AccessibilityFocusState private var headingFocused: Bool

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
            if typeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 0) { title; headerActions }
                    .padding(.horizontal, 18).padding(.top, 14)
            } else {
                HStack(spacing: 0) { title; Spacer(minLength: 4); headerActions }
                    .padding(.leading, 22).padding(.trailing, 10).padding(.top, 14)
            }

            if searching {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                    TextField("Find a class or chat", text: $search)
                        .focused($searchFocused)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.search)
                    if !search.isEmpty {
                        Button("Clear search", systemImage: "xmark.circle.fill") { search = "" }
                            .labelStyle(.iconOnly).foregroundStyle(.secondary)
                    }
                }
                .padding(.horizontal, 14).frame(minHeight: 44)
                .background(Color(uiColor: .tertiarySystemFill), in: .capsule)
                .padding(.horizontal, 14).padding(.top, 6)
            }

            List {
                ForEach(visibleClasses) { course in
                    classRow(course)
                }
                if !chats.history(for: nil).isEmpty && query.isEmpty {
                    destinationRow("Unfiled chats", symbol: "tray", selected: unfiled) {
                        navigate(.unfiled)
                    }
                }
                if !visibleChats.isEmpty {
                    Section {
                        ForEach(visibleChats) { session in
                            Button { navigate(.chat(session)) } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: "text.bubble").foregroundStyle(.secondary)
                                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                                        .frame(width: 24).accessibilityHidden(true)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(session.name).lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                                        if !query.isEmpty, let name = classes.classes.first(where: { $0.id == session.classId })?.name {
                                            Text(name).font(.caption).foregroundStyle(.secondary)
                                        }
                                    }
                                }
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .contextMenu { chatActions(session) }
                            .accessibilityAction(named: "Rename") { beginRename(session) }
                            .accessibilityAction(named: "Delete") { deleteTarget = session }
                            .listRowInsets(.init(top: 0, leading: 22, bottom: 0, trailing: 18))
                            .listRowBackground(Color.clear).listRowSeparator(.hidden)
                        }
                    } header: {
                        Text(query.isEmpty ? "Recent chats" : "Matching chats")
                            .font(.subheadline.weight(.semibold)).textCase(nil).foregroundStyle(.secondary)
                            .padding(.leading, 6).accessibilityAddTraits(.isHeader)
                    }
                    .listSectionSeparator(.hidden)
                }
                Group {
                    if !query.isEmpty && visibleClasses.isEmpty && visibleChats.isEmpty {
                        Text("No matching classes or chats").font(.subheadline).foregroundStyle(.secondary)
                    } else if classes.classes.isEmpty && !classes.isLoading && query.isEmpty {
                        Button("Create your first class") { navigate(.create) }
                    }
                    if let error = chats.historyError {
                        Text(error).font(.footnote).foregroundStyle(.secondary)
                        Button("Reload chats") { Task { await chats.refreshHistory() } }
                    }
                }
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            }
            .listStyle(.plain).scrollContentBackground(.hidden)
            .listRowSpacing(0)
            .environment(\.defaultMinListRowHeight, 44)
            .contentMargins(.top, 9, for: .scrollContent)
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await classes.fetchClasses(force: true); await chats.refreshHistory() }

            Divider().padding(.horizontal, 18).accessibilityHidden(true)
            Button { navigate(.management) } label: {
                Label("Manage classes", systemImage: "slider.horizontal.3")
                    .font(.subheadline.weight(.medium))
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain).padding(.horizontal, 22).padding(.vertical, 3)
            .accessibilityIdentifier("manage-classes")
        }
        .onAppear { if isDrawer { headingFocused = true } }
        .onChange(of: searching) { _, active in searchFocused = active }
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

    private var title: some View {
        Text("Classes").font(.title.bold())
            .accessibilityAddTraits(.isHeader).accessibilityFocused($headingFocused)
    }

    private var headerActions: some View {
        HStack(spacing: 0) {
            Button {
                searching.toggle()
                if !searching { search = "" }
            } label: {
                Image(systemName: searching ? "magnifyingglass.circle.fill" : "magnifyingglass")
                    .frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(searching ? "Close search" : "Search classes and chats")
            Button { navigate(.create) } label: {
                Image(systemName: "plus").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("New class").accessibilityIdentifier("create-class")
            if isDrawer {
                Button { navigate(.close) } label: {
                    Image(systemName: "xmark").frame(width: 44, height: 44).contentShape(Rectangle())
                }.accessibilityLabel("Close class list")
            }
        }
        .font(.body.weight(.medium)).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .buttonStyle(.plain)
    }

    private func classRow(_ course: UserClass) -> some View {
        destinationRow(course.name, symbol: course.symbol, selected: course.id == selectedID) {
            navigate(.course(course))
        }
        .contextMenu {
            Button("Add documents", systemImage: "doc.badge.plus") { navigate(.importReadings(course)) }
            Button("Edit class", systemImage: "pencil") { navigate(.edit(course)) }
        }
        .accessibilityAction(named: "Add documents") { navigate(.importReadings(course)) }
        .accessibilityAction(named: "Edit class") { navigate(.edit(course)) }
    }

    private func destinationRow(_ title: String, symbol: String, selected: Bool, action: @escaping () -> Void) -> some View {
        let accent = themes.workspaceAccent
        return Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol).symbolVariant(selected ? .fill : .none)
                    .foregroundStyle(selected ? accent : .secondary)
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    .frame(width: 24).accessibilityHidden(true)
                Text(title).fontWeight(selected ? .semibold : .regular)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if selected {
                    Image(systemName: "checkmark").font(.subheadline.bold()).foregroundStyle(accent)
                        .dynamicTypeSize(...DynamicTypeSize.xxxLarge).accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 6).frame(minHeight: 48)
            .background(selected ? (themes.selectedTheme?.selection ?? Color(uiColor: .secondarySystemFill)) : .clear,
                        in: .rect(cornerRadius: 13))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title).accessibilityAddTraits(selected ? .isSelected : [])
        .listRowInsets(.init(top: 1, leading: 10, bottom: 1, trailing: 10))
        .listRowSeparator(.hidden)
        .listRowBackground(Color.clear)
    }

    private func beginRename(_ item: ChatSession) { newName = item.name; renameTarget = item }
    @ViewBuilder private func chatActions(_ item: ChatSession) -> some View {
        Button("Rename", systemImage: "pencil") { beginRename(item) }
        Button("Delete", systemImage: "trash", role: .destructive) { deleteTarget = item }
    }
}

enum SidebarSelection {
    case course(UserClass), chat(ChatSession), edit(UserClass), importReadings(UserClass), unfiled, create, management, close
}
