import UniformTypeIdentifiers
import SwiftUI
import PDFKit

struct PickedReading: Identifiable {
    let id = UUID()
    let data: Data
    let name: String
    let pageCount: Int?
    init(_ url: URL) throws {
        let granted = url.startAccessingSecurityScopedResource()
        defer { if granted { url.stopAccessingSecurityScopedResource() } }
        guard (try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        data = try Data(contentsOf: url)
        guard data.count <= 4 * 1024 * 1024 else { throw ReadingError.tooLarge }
        name = url.lastPathComponent
        if url.pathExtension.lowercased() == "pdf" {
            guard let pdf = PDFDocument(data: data), !pdf.isLocked, pdf.pageCount > 0 else { throw ReadingError.unreadable }
            pageCount = pdf.pageCount
        } else { pageCount = nil }
    }
}

struct ChapterImportView: View {
    let file: PickedReading
    let className: String?
    let complete: (ReadingSource, Bool) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var first = "1"
    @State private var last: String
    @State private var assign = true
    @State private var source: ReadingSource?
    @State private var message = ""
    init(file: PickedReading, className: String?, complete: @escaping (ReadingSource, Bool) -> Void) {
        self.file = file; self.className = className; self.complete = complete
        _last = State(initialValue: String(min(24, file.pageCount ?? 1)))
    }
    var body: some View {
        NavigationStack {
            Form {
                Section { Text(file.name) }
                if let count = file.pageCount {
                    Section("Study pages · \(count) in original") {
                        LabeledContent("From page") { TextField("From page", text: $first).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                        LabeledContent("To page") { TextField("To page", text: $last).keyboardType(.numberPad).multilineTextAlignment(.trailing) }
                        Text(message).font(.footnote).foregroundStyle(.secondary)
                    }
                } else if !message.isEmpty { Text(message) }
                if let className { Toggle("Add to " + className, isOn: $assign) }
            }
            .navigationTitle(file.pageCount == nil ? "Add reading" : "Choose study pages")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { if let source { complete(source, assign) } }
                        .disabled(source == nil || (file.pageCount != nil && (source?.firstPage != Int(first) || source?.pages.count != Int(last))))
                }
            }
            .task(id: [first, last]) {
                source = nil
                guard let a = Int(first), let b = Int(last), a > 0, b >= a, b <= (file.pageCount ?? 1), b - a < 24 else {
                    message = "Choose up to 24 consecutive pages inside this PDF."; return
                }
                message = "Checking pages…"
                do {
                    try await Task.sleep(for: .milliseconds(150))
                    let data = file.data, name = file.name
                    let prepared = try await Task.detached { try ReadingSource.open(data, filename: name, range: a...b) }.value
                    guard !Task.isCancelled else { return }
                    source = prepared; message = file.pageCount == nil ? "" : prepared.searchSummary
                } catch { if !Task.isCancelled { message = error.localizedDescription } }
            }
        }
    }
}

struct ClassReadingImporter: ViewModifier {
    @Binding var isPresented: Bool
    let course: UserClass?
    @EnvironmentObject private var documents: DocumentManager
    @EnvironmentObject private var rewards: RewardsManager
    @State private var picked: PickedReading?
    @State private var problem: String?

    func body(content: Content) -> some View {
        content
            .fileImporter(isPresented: $isPresented, allowedContentTypes: [.pdf, .plainText, UTType(filenameExtension: "md") ?? .text]) { result in
                do { picked = try PickedReading(result.get()) }
                catch { if (error as NSError).code != NSUserCancelledError { problem = error.localizedDescription } }
            }
            .sheet(item: $picked) { file in
                ChapterImportView(file: file, className: course?.name) { prepared, assign in
                    let destination = assign ? course?.id : nil
                    picked = nil
                    Task {
                        if await documents.uploadDocument(data: file.data, filename: file.name, classId: destination, prepared: prepared) {
                            await rewards.trackDocumentUploaded()
                        } else {
                            problem = documents.error ?? "The document could not be saved."
                        }
                    }
                }
            }
            .alert("Couldn’t add the document", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
                Button("OK") {}
            } message: { Text(problem ?? "") }
    }
}
