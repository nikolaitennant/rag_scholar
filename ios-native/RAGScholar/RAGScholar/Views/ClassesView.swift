import SwiftUI

private enum ClassSortOption { case name, createdDate, domainType }

struct ClassesView: View {
    var onOpen: ((UserClass) -> Void)?
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var themes: ThemeManager
    @EnvironmentObject private var classManager: ClassManager
    @Environment(\.colorScheme) private var scheme
    @State private var showingCreateClass = false
    @State private var editingClass: UserClass?
    @State private var searchText = ""
    @State private var isEditMode = false
    @State private var selectedClasses: Set<String> = []
    @State private var sortOption: ClassSortOption = .name
    @State private var filterDomains: Set<DomainType> = []
    @State private var confirmingDelete = false

    var body: some View {
        List {
            ForEach(filteredClasses) { course in
                Button {
                    if isEditMode {
                        if !selectedClasses.insert(course.id).inserted { selectedClasses.remove(course.id) }
                    } else if let onOpen { onOpen(course) }
                    else { classManager.selectClass(course); dismiss() }
                } label: {
                    HStack(spacing: 12) {
                        if isEditMode {
                            Image(systemName: selectedClasses.contains(course.id) ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(.tint)
                        }
                        Image(systemName: course.symbol).foregroundStyle(.tint)
                            .dynamicTypeSize(...DynamicTypeSize.xxxLarge).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(course.name).font(.headline)
                            Text(course.kind == "project" ? "Project · " + course.domainType.displayName : course.domainType.displayName)
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 0)
                        if !isEditMode && classManager.activeClass?.id == course.id {
                            Image(systemName: "checkmark").foregroundStyle(.tint)
                        }
                    }
                    .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits((isEditMode ? selectedClasses.contains(course.id) : classManager.activeClass?.id == course.id) ? .isSelected : [])
            }
        }
        .overlay {
            if filteredClasses.isEmpty {
                if classManager.classes.isEmpty {
                    ContentUnavailableView {
                        Label("No classes yet", systemImage: "folder.badge.plus")
                    } actions: {
                        Button("Create a class") { showingCreateClass = true }
                    }
                } else if !searchText.isEmpty {
                    ContentUnavailableView.search(text: searchText)
                } else {
                    ContentUnavailableView {
                        Label("No matching classes", systemImage: "line.3.horizontal.decrease")
                    } actions: {
                        Button("Clear filters") { filterDomains.removeAll() }
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(themes.workspacePaper(scheme))
        .tint(themes.workspaceAccent(scheme))
        .navigationTitle("Manage classes")
        .searchable(text: $searchText, prompt: "Search classes")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
            ToolbarItemGroup(placement: .topBarTrailing) {
                if isEditMode {
                    Button("Done") { isEditMode = false; selectedClasses.removeAll() }
                } else {
                    Menu {
                        Button("Select classes", systemImage: "checkmark.circle") { isEditMode = true }
                        Picker("Sort by", selection: $sortOption) {
                            Text("Name").tag(ClassSortOption.name)
                            Text("Date created").tag(ClassSortOption.createdDate)
                            Text("Subject").tag(ClassSortOption.domainType)
                        }
                        Menu("Filter by subject", systemImage: "line.3.horizontal.decrease") {
                            ForEach(DomainType.allCases, id: \.self) { domain in
                                Toggle(domain.displayName, isOn: Binding(get: { filterDomains.contains(domain) }, set: { selected in
                                    if selected { filterDomains.insert(domain) } else { filterDomains.remove(domain) }
                                }))
                            }
                            if !filterDomains.isEmpty { Button("Clear filters") { filterDomains.removeAll() } }
                        }
                    } label: { Label("Class options", systemImage: "ellipsis") }
                    Button("Add class", systemImage: "plus") { showingCreateClass = true }
                }
            }
            if isEditMode && !selectedClasses.isEmpty {
                ToolbarItemGroup(placement: .bottomBar) {
                    Button("Delete", systemImage: "trash", role: .destructive) { confirmingDelete = true }
                    Spacer()
                    if selectedClasses.count == 1 {
                        Button("Edit", systemImage: "pencil") {
                            editingClass = classManager.classes.first { selectedClasses.contains($0.id) }
                        }
                    }
                }
            }
        }
        .sheet(isPresented: $showingCreateClass) { ClassDetailsForm() }
        .sheet(item: $editingClass) { ClassDetailsForm(editing: $0) }
        .confirmationDialog("Delete the selected classes?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive, action: deleteSelectedClasses)
        }
    }

    private var filteredClasses: [UserClass] {
        var classes = classManager.classes

        // Apply search filter
        if !searchText.isEmpty {
            classes = classes.filter { userClass in
                userClass.name.localizedCaseInsensitiveContains(searchText) ||
                userClass.domainType.displayName.localizedCaseInsensitiveContains(searchText)
            }
        }

        // Apply domain filter
        if !filterDomains.isEmpty {
            classes = classes.filter { userClass in
                filterDomains.contains(userClass.domainType)
            }
        }

        // Apply sorting
        switch sortOption {
        case .name:
            return classes.sorted { $0.name.localizedCaseInsensitiveCompare($1.name) == .orderedAscending }
        case .createdDate:
            return classes.sorted { ($0.createdAt ?? "") > ($1.createdAt ?? "") }
        case .domainType:
            return classes.sorted { $0.domainType.displayName.localizedCaseInsensitiveCompare($1.domainType.displayName) == .orderedAscending }
        }
    }

    private func deleteSelectedClasses() {
        for classId in selectedClasses {
            Task {
                await classManager.deleteClass(classId)
            }
        }
        selectedClasses.removeAll()
        isEditMode = false
    }
}
