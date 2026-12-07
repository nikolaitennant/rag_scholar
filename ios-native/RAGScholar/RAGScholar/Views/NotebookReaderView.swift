import SwiftUI
import FirebaseAuth
import UniformTypeIdentifiers
import PDFKit

struct NotebookReaderView: View {
    @Environment(\.dismiss) private var dismiss
    var canDismiss = false
    var openWorkspace: (() -> Void)? = nil
    @EnvironmentObject private var authentication: AuthenticationManager
    @State private var documents: [ReadingSource] = []
    @State private var selected = "ingenuity-flight-note"
    @State private var question = ""
    @State private var result: ReadingAnswer?
    @State private var lastQuestion = ""
    @State private var finished = false
    @State private var busy = false
    @State private var notice = ""
    @State private var showLibrary = false
    @State private var showImport = false
    @State private var pickedReading: PickedReading?
    @State private var showEvidence = false
    @State private var showLogin = false
    @State private var showRemove = false
    @State private var deletingAccount = false
    @State private var deletionPassword = ""
    @State private var showOriginal = false
    @State private var importAfterLibrary = false
    @State private var originalAfterEvidence = false
    @State private var pendingSave: ReadingSource?
    @State private var synced = false
    @FocusState private var writing: Bool

    private var source: ReadingSource? { documents.first { $0.id == selected } }
    private let questionHint = "How long did Ingenuity’s first flight last?"
    private let report = URL(string: "https://www.nasa.gov/news-release/nasas-ingenuity-mars-helicopter-succeeds-in-historic-first-flight/")!

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if source?.original == nil, let imageURL = Bundle.main.url(forResource: "ingenuity-shadow", withExtension: "jpg"),
                       let photo = UIImage(contentsOfFile: imageURL.path) {
                        Image(uiImage: photo).resizable().scaledToFill().frame(height: 154).frame(maxWidth: .infinity)
                            .clipped().accessibilityLabel("Ingenuity’s shadow photographed from above, NASA/JPL-Caltech.")
                    }
                    Text(source?.name ?? "Your documents")
                        .font(.system(.largeTitle, design: .serif)).fontWeight(.medium).accessibilityAddTraits(.isHeader)
                    if let source {
                        if source.original == nil { Text("NASA/JPL-Caltech · 19 April 2021").font(.subheadline).foregroundStyle(.secondary) }
                        else { fileActions(source) }
                    }
                    Divider()
                    Text("Ask this document").font(.headline)
                    HStack {
                        TextField("What would you like to find?", text: $question, axis: .vertical)
                            .lineLimit(1...3).focused($writing).onSubmit { ask(question) }
                        Button { ask(question) } label: { Image(systemName: "arrow.up.circle.fill").font(.title2) }
                            .accessibilityLabel("Ask").disabled(question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy)
                    }.padding(12).background(.thinMaterial, in: RoundedRectangle(cornerRadius: 14))
                    if source?.original == nil && !finished && !busy {
                        Button(questionHint) { ask(questionHint) }.font(.subheadline).multilineTextAlignment(.leading)
                    }
                    if busy { ProgressView().accessibilityLabel("Reading") }
                    if !notice.isEmpty { Text(notice).foregroundStyle(.secondary).font(.subheadline) }
                    if finished {
                        if let result, let source {
                            Text("Study answer").font(.headline)
                            Text(result.answer).font(.system(.title, design: .serif)).textSelection(.enabled)
                            Button { showEvidence = true } label: {
                                Label(source.name + (source.mime == "application/pdf" ? " · p. \(result.page)" : " · passage"), systemImage: "text.quote")
                            }
                        } else {
                            Text("No supported answer").font(.headline)
                            Text("Try a name, date or phrase from the document.").foregroundStyle(.secondary)
                        }
                    }
                }.frame(maxWidth: 630, alignment: .leading).padding()
            }
            .navigationTitle("RAG Scholar").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if canDismiss {
                    ToolbarItem(placement:.cancellationAction) { Button("Done") { dismiss() } }
                }
                ToolbarItem(placement: .topBarLeading) {
                    Button { showLibrary = true } label: { Label("Documents", systemImage: "books.vertical") }.disabled(busy)
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        if authentication.user == nil { Button("Sign in to your library") { showLogin = true } }
                        else {
                            Button("Sign out") { do { try authentication.signOut() } catch { notice = error.localizedDescription } }
                            Button("Delete account", role: .destructive) { deletingAccount = true }
                        }
                        if let openWorkspace { Button("Open research workspace", action: openWorkspace) }
                        Link("Privacy and support", destination: URL(string: "https://ragscholarai.web.app/reader-privacy.html")!)
                    } label: { Label("Account and support", systemImage: "person.crop.circle") }
                }
            }
            .sheet(isPresented: $showLibrary, onDismiss: {
                if importAfterLibrary { importAfterLibrary = false; showImport = true }
            }) { librarySheet }
            .sheet(isPresented: $showLogin, onDismiss: { if authentication.user == nil { pendingSave = nil } }) {
                NavigationStack {
                    LoginView().toolbar { Button("Done") { showLogin = false } }
                }
            }
            .sheet(isPresented: $showEvidence, onDismiss: {
                if originalAfterEvidence { originalAfterEvidence = false; showOriginal = true }
            }) { evidenceSheet }
            .sheet(isPresented: $showOriginal) { originalView }
            .fileImporter(isPresented: $showImport, allowedContentTypes: [.pdf,.plainText,UTType(filenameExtension: "md") ?? .plainText]) { result in
                do {
                    guard documents.filter({ $0.original != nil }).count < 6 else { throw ReadingError.full }
                    pickedReading = try PickedReading(result.get())
                } catch { if (error as NSError).code != NSUserCancelledError { notice = error.localizedDescription } }
            }
            .sheet(item: $pickedReading) { picked in
                ChapterImportView(file: picked, className: nil) { file, _ in
                    documents.append(file); choose(file); pickedReading = nil
                }
            }
            .confirmationDialog("Remove this document from your saved library?", isPresented: $showRemove) {
                Button("Remove", role: .destructive) { Task { await remove() } }
                Button("Cancel", role: .cancel) {}
            }
            .alert("Permanently delete your account?", isPresented: $deletingAccount) {
                SecureField("Current password", text: $deletionPassword)
                Button("Delete account", role: .destructive) {
                    let password = deletionPassword
                    deletionPassword = ""
                    guard let user = authentication.user else { return }
                    Task {
                        busy = true
                        defer { busy = false }
                        do {
                            try await ReadingNotebook.eraseAccount(user, password: password)
                            notice = "Your account and saved reader documents have been deleted."
                        } catch { notice = "Deletion could not finish. Check your password and connection, then try again." }
                    }
                }.disabled(deletionPassword.isEmpty)
                Button("Cancel", role: .cancel) { deletionPassword = "" }
            } message: { Text("This deletes your sign-in, saved files, classes and chat history. Enter your password to confirm.") }
        }
        .task {
            if documents.isEmpty {
                do { documents.insert(try ReadingSource.firstFlight(), at: 0) }
                catch { notice = error.localizedDescription }
            }
            await loadSaved()
        }
        .onChange(of: authentication.user?.uid) { old, new in
            if old != nil && old != new {
                documents.removeAll(where: { $0.original != nil })
                selected = "ingenuity-flight-note"; question = ""; result = nil; finished = false; showEvidence = false; showOriginal = false
                pendingSave = nil
            }
            if new != nil { showLogin = false }
            Task { await loadSaved() }
        }
    }

    @ViewBuilder private func fileActions(_ file: ReadingSource) -> some View {
        HStack {
            if file.mime == "application/pdf" {
                VStack(alignment: .leading) {
                    Text("Pages \(file.firstPage ?? 1)–\(file.pages.count) of \(file.totalPages ?? file.pages.count)")
                    Text(file.searchSummary).font(.caption)
                    Button("Open original PDF") { showOriginal = true }
                }
            } else { Text("Text document").foregroundStyle(.secondary) }
            Spacer()
            if file.slot == nil {
                Button("Save to library") {
                    if authentication.user == nil { pendingSave = file; showLogin = true }
                    else { Task { await save(file) } }
                }.disabled(busy || (authentication.user != nil && !synced))
                Button("Close") {
                    documents.removeAll { $0.id == file.id }
                    if let first = documents.first { choose(first) }
                }.disabled(busy)
            } else { Button("Remove from library") { showRemove = true }.disabled(busy) }
        }.font(.subheadline)
    }

    private var librarySheet: some View {
        NavigationStack {
            List {
                Button { importAfterLibrary = true; showLibrary = false } label: { Label("Open a document", systemImage: "doc.badge.plus") }
                ForEach(documents) { file in
                    Button { choose(file); showLibrary = false } label: {
                        VStack(alignment: .leading) {
                            Text(file.name)
                            Text(file.original == nil ? "NASA · sample" : file.slot == nil ? "On this device" : "Saved to library").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                Text("Study answers use the readings you select. Sign in to save up to 12 documents across devices.").font(.footnote).foregroundStyle(.secondary)
            }.navigationTitle("Documents").toolbar { Button("Done") { showLibrary = false } }
        }.presentationDetents([.medium,.large])
    }

    private var evidenceSheet: some View {
        NavigationStack {
            ScrollView {
                if let result, let source {
                    VStack(alignment: .leading, spacing: 18) {
                        Text(source.name).font(.system(.title2, design: .serif))
                        if source.mime == "application/pdf" { Text("Page \(result.page)").font(.caption) }
                        marked(result).font(.system(.body, design: .serif)).lineSpacing(5).textSelection(.enabled)
                        if source.original == nil { Link("Open NASA’s report ↗", destination: report) }
                        else { Button("Open original file") { originalAfterEvidence = true; showEvidence = false } }
                    }.frame(maxWidth: 630, alignment: .leading).padding()
                }
            }.navigationTitle("Source passage").navigationBarTitleDisplayMode(.inline).toolbar { Button("Done") { showEvidence = false } }
        }.presentationDetents([.medium,.large]).presentationDragIndicator(.visible)
    }

    private func marked(_ answer: ReadingAnswer) -> Text {
        var text = AttributedString(answer.passage)
        if let range = text.range(of: answer.answer) { text[range].backgroundColor = .yellow; text[range].foregroundColor = .black }
        return Text(text)
    }

    private var originalView: some View {
        NavigationStack {
            Group {
                if let file = source, let bytes = file.original {
                    if file.mime == "application/pdf" {
                        ReadingPDFView(page: result?.page ?? file.firstPage ?? 1, quote: result?.passage) { PDFDocument(data: bytes) }
                            .id(file.id)
                    }
                    else { ScrollView { Text(String(decoding: bytes, as: UTF8.self)).textSelection(.enabled).padding() } }
                }
            }.navigationTitle(source?.name ?? "Original").navigationBarTitleDisplayMode(.inline).toolbar { Button("Done") { showOriginal = false } }
        }
    }

    private func choose(_ file: ReadingSource) {
        selected = file.id; question = ""; result = nil; lastQuestion = ""; finished = false; notice = ""; writing = false
    }

    private func ask(_ query: String) {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let source, !busy, !q.isEmpty else { return }
        guard source.pages.contains(where: { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) else {
            notice = source.searchSummary; return
        }
        guard q.utf16.count <= 1800 else { notice = "Keep your question under 1,800 characters."; return }
        guard let uid = authentication.user?.uid else { showLogin = true; return }
        guard source.id == "ingenuity-flight-note" || source.slot != nil else {
            notice = "Save this document to your library before asking about it."; return
        }
        let prior = result.map { ["question": String(lastQuestion.prefix(600)), "answer": String($0.answer.prefix(850))] }
        writing = false; busy = true; question = q; finished = false; notice = ""
        Task {
            defer { busy = false }
            do {
                let (answer, citations) = try await StudyCloudAnswers.answer(q, sourceID: source.id, previous: prior)
                guard selected == source.id, authentication.user?.uid == uid else { return }
                let clean = answer.replacingOccurrences(of: #"\s*\[CITE:\d+\]"#, with: "", options: .regularExpression)
                if let citation = citations.first, let quote = citation["preview"] as? String {
                    result = ReadingAnswer(answer: clean, passage: quote, page: citation["page"] as? Int ?? 1)
                    finished = true
                } else { result = nil; notice = clean }
                lastQuestion = q
            } catch { notice = error.localizedDescription }
        }
    }

    private func loadSaved() async {
        synced = false
        guard let uid = authentication.user?.uid else { return }
        do {
            let saved = try await ReadingNotebook.load(uid)
            guard authentication.user?.uid == uid else { return }
            documents.removeAll(where: { old in old.slot != nil || saved.contains { old.id == $0.id } })
            documents += saved; synced = true
            if let file = pendingSave { pendingSave = nil; await save(file) }
        } catch { if authentication.user?.uid == uid { notice = "Couldn’t open your saved library. Check your connection." } }
    }

    private func save(_ file: ReadingSource) async {
        guard let uid = authentication.user?.uid else { return }
        busy = true; defer { busy = false }
        do {
            let slot = try await ReadingNotebook.save(file, owner: uid)
            guard authentication.user?.uid == uid, let i = documents.firstIndex(where: { $0.id == file.id }) else { return }
            documents[i].slot = slot; notice = "Saved to your private library."
        } catch { notice = error.localizedDescription }
    }

    private func remove() async {
        guard let file = source, let uid = authentication.user?.uid else { return }
        do {
            try await ReadingNotebook.remove(file, owner: uid)
            guard authentication.user?.uid == uid else { return }
            documents.removeAll(where: { $0.id == file.id })
            if let sample = documents.first { choose(sample) }
        } catch { notice = error.localizedDescription }
    }
}

struct ReadingPDFView: UIViewRepresentable {
    let page: Int
    let quote: String?
    let loadDocument: () -> PDFDocument?

    final class CitedPageView: PDFView {
        struct Target: Equatable {
            let page: Int
            let quote: String?
        }

        var target: Target? {
            didSet { if target != oldValue { setNeedsLayout() } }
        }
        private var displayed: Target?

        override func layoutSubviews() {
            super.layoutSubviews()
            // A sheet can receive its citation before PDFKit has a viewport to scroll.
            guard window != nil, bounds.width > 0, bounds.height > 0, document != nil,
                  let target, displayed != target else { return }
            displayed = target
            ReadingPDFView.open(page: target.page, quote: target.quote, in: self)
        }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window != nil { setNeedsLayout() }
        }
    }

    func makeUIView(context: Context) -> CitedPageView {
        let view = CitedPageView()
        view.document = loadDocument()
        view.autoScales = true
        return view
    }

    func updateUIView(_ view: CitedPageView, context: Context) {
        view.target = .init(page: page, quote: quote)
    }

    static func open(page number: Int, quote: String?, in view: PDFView) {
        view.highlightedSelections = []
        guard let document = view.document, number >= 1, number <= document.pageCount,
              let page = document.page(at: number - 1) else { return }
        view.go(to: page)
        guard let text = page.string, let quote else { return }
        let words = quote.split(whereSeparator: \.isWhitespace)
        guard !words.isEmpty else { return }
        let pattern = words.map { NSRegularExpression.escapedPattern(for: String($0)) }.joined(separator: "\\s+")
        let fullRange = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(in: text, range: fullRange) else { return }
        let next = match.range.location + 1
        guard regex.firstMatch(in: text, range: NSRange(location: next, length: fullRange.length - next)) == nil,
              let selection = page.selection(for: match.range) else { return }
        selection.color = UIColor.systemYellow.withAlphaComponent(0.55)
        view.highlightedSelections = [selection]
        view.go(to: selection)
    }
}
