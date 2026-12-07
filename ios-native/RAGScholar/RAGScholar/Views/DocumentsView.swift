import SwiftUI
import QuickLook
import UniformTypeIdentifiers

private enum DocumentFilter: String, CaseIterable { case currentClass = "This class", all = "All documents", unassigned = "Unassigned" }
private enum DocumentSort: String, CaseIterable { case uploadDate = "Date added", name = "Name", size = "Size" }

struct DocumentsView: View {
    let course: UserClass?
    var onDone: (() -> Void)?
    @EnvironmentObject private var documents: DocumentManager
    @EnvironmentObject private var classes: ClassManager
    @Environment(\.dismiss) private var dismiss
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

    init(course: UserClass? = nil, onDone: (() -> Void)? = nil) {
        self.onDone = onDone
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
                Section(filter == .currentClass ? course?.name ?? "" : filter.rawValue) {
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
                                        Text(document.filename).font(.body.weight(.medium)).lineLimit(3)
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
                }
            }
            if documents.isUploading { ProgressView("Adding document…") }
        }
        .navigationTitle("Documents").navigationBarTitleDisplayMode(.inline)
        .searchable(text: $search, prompt: "Search documents")
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button("Done") { if let onDone { onDone() } else { dismiss() } } }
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
    @Environment(\.colorScheme) var colorScheme
    @State private var documentURL: URL?
    @State private var isLoading = true
    @State private var errorMessage: String?

    var body: some View {
        NavigationStack {
            ZStack {
                if isLoading {
                    VStack(spacing: 16) {
                        ProgressView()
                            .scaleEffect(1.2)
                        Text("Loading document...")
                            .font(.system(size: 15))
                            .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                    }
                } else if let errorMessage = errorMessage {
                    VStack(spacing: 16) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.system(size: 48))
                            .foregroundColor(colorScheme == .dark ? .white.opacity(0.3) : .black.opacity(0.3))
                        Text(errorMessage)
                            .font(.system(size: 15))
                            .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal)
                    }
                } else if let url = documentURL {
                    // Display document preview
                    OriginalDocumentPreview(url: url)
                        .ignoresSafeArea(edges: .bottom)
                } else {
                    // Fallback: Show document info
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            // Document Info Section
                            VStack(alignment: .leading, spacing: 16) {
                                Text("Document Info")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.6))
                                    .textCase(.uppercase)

                                VStack(spacing: 12) {
                                    InfoRow(label: "File Type", value: document.fileType?.uppercased() ?? "Unknown")

                                    if let chunks = document.chunks {
                                        InfoRow(label: "Chunks", value: "\(chunks)")
                                    }

                                    if let uploadDate = document.uploadDate {
                                        InfoRow(label: "Upload Date", value: uploadDate)
                                    }

                                    if let collection = document.collection {
                                        InfoRow(label: "Collection", value: collection)
                                    }
                                }
                            }
                            .padding(.horizontal)

                            // Assigned Classes
                            if let assignedClasses = document.assignedClasses, !assignedClasses.isEmpty {
                                VStack(alignment: .leading, spacing: 16) {
                                    Text("Assigned Classes")
                                        .font(.system(size: 14, weight: .semibold))
                                        .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.6))
                                        .textCase(.uppercase)

                                    VStack(spacing: 8) {
                                        ForEach(assignedClasses, id: \.self) { classId in
                                            if let userClass = classManager.classes.first(where: { $0.id == classId }) {
                                                HStack {
                                                    Image(systemName: userClass.domainType.icon)
                                                        .font(.system(size: 16))
                                                        .foregroundColor(Color(red: 0.61, green: 0.42, blue: 1.0))

                                                    Text(userClass.name)
                                                        .font(.system(size: 16, weight: .medium))
                                                        .foregroundColor(colorScheme == .dark ? .white : .black)

                                                    Spacer()

                                                    Text(userClass.domainType.displayName)
                                                        .font(.system(size: 14))
                                                        .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.6))
                                                }
                                                .padding(12)
                                                .background(
                                                    RoundedRectangle(cornerRadius: 12)
                                                        .fill(colorScheme == .dark ? Color.white.opacity(0.05) : Color.black.opacity(0.05))
                                                )
                                            }
                                        }
                                    }
                                }
                                .padding(.horizontal)
                            }
                        }
                        .padding(.vertical)
                    }
                }
            }
            .background(colorScheme == .dark ? Color(red: 0.11, green: 0.11, blue: 0.11) : Color.white)
            .navigationTitle(document.filename)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundColor(colorScheme == .dark ? .white : .black)
                    }
                }
            }
            .onAppear {
                loadDocument()
            }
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

struct InfoRow: View {
    let label: String
    let value: String
    @Environment(\.colorScheme) var colorScheme

    var body: some View {
        HStack {
            Text(label)
                .font(.system(size: 15, weight: .medium))
                .foregroundColor(colorScheme == .dark ? .white.opacity(0.7) : .black.opacity(0.7))

            Spacer()

            Text(value)
                .font(.system(size: 15))
                .foregroundColor(colorScheme == .dark ? .white : .black)
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12)
                .fill(colorScheme == .dark ? Color.white.opacity(0.05) : Color.black.opacity(0.05))
        )
    }
}

// MARK: - Document Summary View

struct DocumentSummaryView: View {
    let document: Document
    let onViewFullDocument: () -> Void

    @EnvironmentObject var classManager: ClassManager
    @Environment(\.dismiss) var dismiss
    @Environment(\.colorScheme) var colorScheme
    @State private var summary: String?
    @State private var isLoading = true
    @State private var errorMessage: String?

    private let apiService = APIService.shared

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    if isLoading {
                        VStack(spacing: 16) {
                            ProgressView()
                                .scaleEffect(1.2)
                            Text(LocalDevelopment.enabled ? "Generating summary…" : "Opening passage…")
                                .font(.system(size: 15))
                                .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 60)
                    } else if let errorMessage = errorMessage {
                        VStack(spacing: 16) {
                            Image(systemName: "exclamationmark.triangle")
                                .font(.system(size: 48))
                                .foregroundColor(colorScheme == .dark ? .white.opacity(0.3) : .black.opacity(0.3))
                            Text(errorMessage)
                                .font(.system(size: 15))
                                .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.5))
                                .multilineTextAlignment(.center)
                        }
                        .padding(.horizontal)
                        .padding(.vertical, 60)
                    } else if let summary = summary {
                        VStack(alignment: .leading, spacing: 24) {
                            // Summary Section
                            VStack(alignment: .leading, spacing: 12) {
                                Text(LocalDevelopment.enabled ? "Summary" : "Source excerpt")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.6))
                                    .textCase(.uppercase)

                                Text(summary)
                                    .font(.system(size: 16, weight: .regular))
                                    .foregroundColor(colorScheme == .dark ? .white : .black)
                                    .lineSpacing(6)
                            }
                            .padding(.horizontal, 20)

                            // Document Info
                            VStack(alignment: .leading, spacing: 16) {
                                Text("Document Info")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundColor(colorScheme == .dark ? .white.opacity(0.6) : .black.opacity(0.6))
                                    .textCase(.uppercase)

                                VStack(spacing: 12) {
                                    if let fileType = document.fileType {
                                        InfoRow(label: "File Type", value: fileType.uppercased())
                                    }

                                    if let chunks = document.chunks {
                                        InfoRow(label: "Chunks", value: "\(chunks)")
                                    }

                                    if let uploadDate = document.uploadDate {
                                        InfoRow(label: "Upload Date", value: uploadDate)
                                    }
                                }
                            }
                            .padding(.horizontal, 20)

                            // View Full Document Button
                            Button(action: onViewFullDocument) {
                                HStack(spacing: 8) {
                                    Image(systemName: "doc.text.fill")
                                        .font(.system(size: 16, weight: .semibold))
                                    Text("View Full Document")
                                        .font(.system(size: 16, weight: .semibold))
                                }
                                .foregroundColor(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 16)
                                .background(
                                    Capsule()
                                        .fill(
                                            LinearGradient(
                                                colors: [
                                                    Color(red: 0.61, green: 0.42, blue: 1.0),
                                                    Color(red: 0.64, green: 0.47, blue: 1.0)
                                                ],
                                                startPoint: .leading,
                                                endPoint: .trailing
                                            )
                                        )
                                        .shadow(color: Color(red: 0.61, green: 0.42, blue: 1.0).opacity(0.4), radius: 8, x: 0, y: 0)
                                )
                            }
                            .buttonStyle(.plain)
                            .padding(.horizontal, 20)
                            .padding(.top, 8)
                        }
                    }
                }
                .padding(.vertical, 20)
            }
            .background(colorScheme == .dark ? Color(red: 0.11, green: 0.11, blue: 0.11) : Color.white)
            .navigationTitle(document.filename)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundColor(colorScheme == .dark ? .white : .black)
                    }
                }
            }
            .onAppear {
                loadSummary()
            }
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
                    self.errorMessage = "Failed to generate summary: \(error.localizedDescription)"
                }
            }
        }
    }
}

#if DEBUG
#Preview {
    DocumentsView()
        .environmentObject(DocumentManager.preview)
        .environmentObject(ClassManager.preview)
        .environmentObject(RewardsManager.preview)
        .background(Color.black)
}
#endif
