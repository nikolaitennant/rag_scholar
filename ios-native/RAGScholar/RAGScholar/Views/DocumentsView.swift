import SwiftUI
import QuickLook
import UniformTypeIdentifiers

private enum DocumentFilter: String, CaseIterable { case currentClass = "This class", all = "All documents", unassigned = "Unassigned" }
private enum DocumentSort: String, CaseIterable { case uploadDate = "Date added", name = "Name", size = "Size" }

struct DocumentsView: View {
    let course: UserClass?
    let sidebarVisible: Bool
    let openClasses: () -> Void
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @EnvironmentObject private var documents: DocumentManager
    @EnvironmentObject private var classes: ClassManager
    @State private var filter: DocumentFilter
    @State private var sort = DocumentSort.uploadDate
    @State private var search = ""
    @State private var importing = false
    @State private var editing = false
    @State private var selection: Set<String> = []
    @State private var renameTarget: Document?
    @State private var newName = ""
    @State private var deletion: [String] = []
    @State private var preview: Document?
    @State private var excerpt: Document?
    @State private var previewAfterExcerpt: Document?

    init(course: UserClass?, sidebarVisible: Bool, openClasses: @escaping () -> Void) {
        self.sidebarVisible = sidebarVisible
        self.openClasses = openClasses
        self.course = course
        _filter = State(initialValue: course == nil ? .all : .currentClass)
    }

    private var visible: [Document] {
        let library: [Document]
        switch filter {
        case .all: library = documents.documents
        case .currentClass: library = documents.getDocuments(for: course?.id)
        case .unassigned: library = documents.documents.filter { $0.assignedClasses?.isEmpty ?? true }
        }
        return library.filter { search.isEmpty || $0.filename.localizedCaseInsensitiveContains(search) }.sorted {
            switch sort {
            case .uploadDate: return ($0.uploadDate ?? "") > ($1.uploadDate ?? "")
            case .name: return $0.filename.localizedStandardCompare($1.filename) == .orderedAscending
            case .size: return ($0.fileSize ?? 0) > ($1.fileSize ?? 0)
            }
        }
    }

    var body: some View {
        List {
            if visible.isEmpty {
                if documents.isLoading {
                    ProgressView("Opening documents")
                } else if let error = documents.error {
                    Text(error)
                    Button("Reload documents") { Task { await documents.fetchDocuments() } }
                } else if !search.isEmpty {
                    ContentUnavailableView.search(text: search)
                } else {
                    ContentUnavailableView {
                        Label("No documents here yet", systemImage: "doc")
                    } actions: {
                        Button("Add documents") { importing = true }
                    }
                }
            } else {
                Section {
                    ForEach(visible) { document in
                        HStack(spacing: 8) {
                            Button {
                                if editing {
                                    if !selection.insert(document.id).inserted { selection.remove(document.id) }
                                } else { preview = document }
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: editing ? (selection.contains(document.id) ? "checkmark.circle.fill" : "circle") : "doc.text")
                                        .foregroundStyle(.tint).accessibilityHidden(true)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(document.filename).font(.body.weight(.medium)).lineLimit(typeSize.isAccessibilitySize ? nil : 3)
                                        if filter != .currentClass, let assigned = document.assignedClasses {
                                            let names = classes.classes.filter { assigned.contains($0.id) }.map(\.name)
                                            if !names.isEmpty { Text(names.joined(separator: ", ")).font(.caption).foregroundStyle(.secondary) }
                                        }
                                    }
                                    Spacer(minLength: 0)
                                }.frame(maxWidth: .infinity, minHeight: 44).contentShape(Rectangle())
                            }.buttonStyle(.plain).accessibilityLabel(document.filename)
                            if !editing {
                                Menu {
                                    Button("Source excerpt", systemImage: "text.quote") { excerpt = document }
                                    assignmentMenu([document.id])
                                    if let course, document.assignedClasses?.contains(course.id) == true {
                                        Button("Remove from this class", systemImage: "folder.badge.minus") {
                                            Task { await documents.removeDocumentFromClass(documentId: document.id, documentSource: document.filename, classId: course.id) }
                                        }
                                    }
                                    Button("Rename", systemImage: "pencil") { beginRename(document) }
                                    Button("Delete", systemImage: "trash", role: .destructive) { deletion = [document.id] }
                                } label: { Image(systemName: "ellipsis").frame(width: 44, height: 44) }
                                .accessibilityLabel("Options for " + document.filename)
                            }
                        }
                    }
                } header: {
                    if filter != .currentClass { Text(filter.rawValue) }
                }
            }
            if documents.isUploading { ProgressView("Adding document…") }
        }
        .scrollContentBackground(.hidden)
        .background(themes.workspacePaper(scheme))
        .navigationTitle("Library").navigationBarTitleDisplayMode(.large)
        .searchable(text: $search, prompt: "Search documents")
        .toolbar {
            if !sidebarVisible {
                ToolbarItem(placement: .topBarLeading) {
                    ClassSwitcherButton(title: course?.name ?? "Choose class", action: openClasses)
                }
            }
            if editing {
                ToolbarItem(placement: .primaryAction) {
                    Button("Finish selection") { editing = false; selection = [] }
                }
                if !selection.isEmpty {
                    ToolbarItemGroup(placement: .bottomBar) {
                        assignmentMenu(selection)
                        Spacer()
                        if selection.count == 1, let doc = documents.documents.first(where: { selection.contains($0.id) }) {
                            Button("Rename") { beginRename(doc) }
                        }
                        Spacer()
                        Button("Delete", role: .destructive) { deletion = Array(selection) }
                    }
                }
            } else {
                ToolbarItem(placement: .primaryAction) {
                    Button { importing = true } label: { Image(systemName: "plus") }.accessibilityLabel("Add documents")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Picker("Show", selection: $filter) {
                            ForEach(DocumentFilter.allCases.filter { course != nil || $0 != .currentClass }, id: \.self) { Text($0.rawValue) }
                        }
                        Picker("Sort by", selection: $sort) {
                            ForEach(DocumentSort.allCases, id: \.self) { Text($0.rawValue) }
                        }
                        if !visible.isEmpty { Button("Select documents") { editing = true } }
                    } label: { Image(systemName: "ellipsis.circle") }.accessibilityLabel("Document options")
                }
            }
        }
        .onChange(of: course?.id) { _, id in
            filter = id == nil ? .all : .currentClass
            editing = false
            selection.removeAll()
            search = ""
        }
        .modifier(ClassReadingImporter(isPresented: $importing, course: course))
        .sheet(item: $preview) { DocumentPreviewView(document: $0) }
        .sheet(item: $excerpt, onDismiss: {
            if let pending = previewAfterExcerpt { previewAfterExcerpt = nil; preview = pending }
        }) { item in
            DocumentSummaryView(document: item) { previewAfterExcerpt = item; excerpt = nil }
        }
        .alert("Rename document", isPresented: Binding(get: { renameTarget != nil }, set: { if !$0 { renameTarget = nil } }),
               presenting: renameTarget) { document in
            TextField("Filename", text: $newName)
            Button("Cancel", role: .cancel) {}
            Button("Save") {
                let value = newName.trimmingCharacters(in: .whitespacesAndNewlines)
                Task { await documents.updateDocument(document.id, filename: value) }
            }.disabled(newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .confirmationDialog("Delete the selected documents?", isPresented: Binding(get: { !deletion.isEmpty }, set: { if !$0 { deletion = [] } }),
                            titleVisibility: .visible, presenting: deletion) { ids in
            Button("Delete", role: .destructive) {
                Task { for id in ids { await documents.deleteDocument(id) }; selection.subtract(ids) }
            }
        }
        .task { await documents.fetchDocuments() }
    }

    private func beginRename(_ document: Document) { newName = document.filename; renameTarget = document }

    @ViewBuilder private func assignmentMenu(_ ids: Set<String>) -> some View {
        if !classes.classes.isEmpty {
            Menu("Add to class", systemImage: "folder.badge.plus") {
                ForEach(classes.classes) { destination in
                    Button(destination.name) {
                        let files = documents.documents.filter { ids.contains($0.id) && !($0.assignedClasses ?? []).contains(destination.id) }
                        Task {
                            for file in files {
                                await documents.assignDocumentToClass(documentId: file.id, documentSource: file.filename, classId: destination.id)
                            }
                            selection.subtract(ids)
                        }
                    }
                }
            }
        }
    }
}

struct DocumentPreviewView: View {
    let document: Document
    @EnvironmentObject var classManager: ClassManager
    @EnvironmentObject var documentManager: DocumentManager
    @Environment(\.dismiss) var dismiss
    @State private var documentURL: URL?
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            Group {
                if isLoading {
                    ProgressView("Opening document…")
                } else if let errorMessage {
                    ContentUnavailableView {
                        Label("Couldn’t open document", systemImage: "doc")
                    } description: { Text(errorMessage) } actions: { Button("Try again", action: loadDocument) }
                } else if let documentURL {
                    OriginalDocumentPreview(url: documentURL).ignoresSafeArea(edges: .bottom)
                } else {
                    List {
                        Section("Document info") {
                            DocumentInfoRows(document: document)
                            if let collection = document.collection { LabeledContent("Collection", value: collection) }
                        }
                        if let assigned = document.assignedClasses, !assigned.isEmpty {
                            Section("Assigned classes") {
                                ForEach(classManager.classes.filter { assigned.contains($0.id) }) { item in
                                    LabeledContent { Text(item.domainType.displayName) } label: {
                                        Label(item.name, systemImage: item.domainType.icon)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(document.filename)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly)
                }
            }
            .onAppear(perform: loadDocument)
        }
    }

    private func loadDocument() {
        isLoading = true
        errorMessage = nil

        Task {
            do {
                // First check if document is already cached
                if let cachedURL = documentManager.getCachedDocumentURL(for: document) {
                    await MainActor.run {
                        self.documentURL = cachedURL
                        self.isLoading = false
                    }
                    return
                }

                // If not cached, download and cache it
                let url = try await documentManager.downloadAndCacheDocument(documentId: document.id)
                await MainActor.run {
                    self.documentURL = url
                    self.isLoading = false
                }
            } catch {
                await MainActor.run {
                    self.isLoading = false
                    self.errorMessage = "Failed to load document: \(error.localizedDescription)"
                }
            }
        }
    }
}

// MARK: - Document QuickLook View

import QuickLook

struct OriginalDocumentPreview: View {
    let url: URL
    var page: Int? = nil
    var quote: String? = nil
    @State private var text: String?
    @State private var couldRead = true

    var body: some View {
        if url.pathExtension.lowercased() == "pdf", let page {
            ReadingPDFView(page: page, quote: quote) { PDFDocument(url: url) }
                .id(url)
        } else if ["txt", "md", "markdown"].contains(url.pathExtension.lowercased()) {
            Group {
                if let text {
                    ScrollView {
                        Text(verbatim: text)
                            .font(.body)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding()
                    }
                } else if couldRead {
                    ProgressView()
                } else {
                    ContentUnavailableView("Unable to read the original text", systemImage: "doc.text")
                }
            }
            .task(id: url) {
                text = nil
                couldRead = true
                let contents = await Task.detached(priority: .userInitiated) {
                    try? String(contentsOf: url, encoding: .utf8)
                }.value
                guard !Task.isCancelled else { return }
                text = contents
                couldRead = contents != nil
            }
        } else {
            DocumentQuickLookView(url: url)
        }
    }
}

struct DocumentQuickLookView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> QLPreviewController {
        let controller = QLPreviewController()
        controller.dataSource = context.coordinator
        return controller
    }

    func updateUIViewController(_ uiViewController: QLPreviewController, context: Context) {}

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    class Coordinator: NSObject, QLPreviewControllerDataSource {
        let parent: DocumentQuickLookView

        init(_ parent: DocumentQuickLookView) {
            self.parent = parent
        }

        func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
            return 1
        }

        func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
            return parent.url as QLPreviewItem
        }
    }
}

private struct DocumentInfoRows: View {
    let document: Document

    var body: some View {
        if let fileType = document.fileType { LabeledContent("File type", value: fileType.uppercased()) }
        if let chunks = document.chunks { LabeledContent("Chunks", value: "\(chunks)") }
        if let uploaded = document.uploadDate {
            LabeledContent("Date added", value: Date.studyTimestamp(uploaded)?.formatted(date: .abbreviated, time: .shortened) ?? uploaded)
        }
    }
}

struct DocumentSummaryView: View {
    let document: Document
    let onViewFullDocument: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var summary: String?
    @State private var isLoading = true
    @State private var errorMessage: String?
    private let apiService = APIService.shared

    var body: some View {
        NavigationStack {
            List {
                if isLoading {
                    ProgressView(LocalDevelopment.enabled ? "Generating summary…" : "Opening passage…")
                } else if let errorMessage {
                    ContentUnavailableView {
                        Label("Couldn’t open passage", systemImage: "text.quote")
                    } description: { Text(errorMessage) } actions: { Button("Try again", action: loadSummary) }
                } else if let summary {
                    Section(LocalDevelopment.enabled ? "Summary" : "Source excerpt") {
                        Text(summary).font(.body).textSelection(.enabled).padding(.vertical, 6)
                    }
                    Section("Document info") { DocumentInfoRows(document: document) }
                }
            }
            .navigationTitle(document.filename)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly)
                }
                if summary != nil {
                    ToolbarItem(placement: .bottomBar) {
                        Button("View full document", systemImage: "doc.text", action: onViewFullDocument)
                            .labelStyle(.titleAndIcon)
                    }
                }
            }
            .onAppear(perform: loadSummary)
        }
    }

    private func loadSummary() {
        isLoading = true
        errorMessage = nil

        Task {
            do {
                let response = try await apiService.getDocumentSummary(id: document.id)
                await MainActor.run {
                    self.summary = response.summary
                    self.isLoading = false
                }
            } catch {
                await MainActor.run {
                    self.isLoading = false
                    self.errorMessage = error.localizedDescription
                }
            }
        }
    }
}

#if DEBUG
#Preview {
    DocumentsView(course: nil, sidebarVisible: false, openClasses: {})
        .environmentObject(ThemeManager.shared)
        .environmentObject(DocumentManager.preview)
        .environmentObject(ClassManager.preview)
        .environmentObject(RewardsManager.preview)
        .background(Color.black)
}
#endif
