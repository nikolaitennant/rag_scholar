import SwiftUI

struct ChatView: View {
    @ObservedObject var thread: StudyConversation
    let course: UserClass?
    let showRecentChats: Bool
    let addDocuments: () -> Void
    let openSession: (ChatSession) -> Void
    @EnvironmentObject private var chats: ChatManager
    @EnvironmentObject private var documents: DocumentManager
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @FocusState private var writing: Bool
    @State private var selectedReading: Document?

    private var readings: [Document] { documents.getDocuments(for: course?.id) }
    private var canSend: Bool {
        !thread.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
        !thread.isLoading && !thread.isSending && (thread.sessionID == nil || thread.loaded) &&
        (course == nil || !readings.isEmpty)
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if thread.isLoading && thread.messages.isEmpty {
                        ProgressView("Opening conversation").frame(maxWidth: .infinity).padding(.top, 32)
                    } else if thread.messages.isEmpty && thread.sessionID == nil {
                        classStart
                    } else {
                        if thread.olderPage != nil {
                            Button("Show earlier messages") { Task { await chats.loadMessages(in: thread, earlier: true) } }
                                .disabled(thread.isLoading)
                        }
                        ForEach(thread.messages) { message in MessageBubble(message: message).id(message.id) }
                        if thread.isSending {
                            ProgressView("Checking your readings…").font(.footnote).padding(.vertical, 6)
                        }
                    }
                    if let error = thread.error {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(error).font(.callout).foregroundStyle(.secondary)
                            if thread.sessionID != nil && !thread.loaded {
                                Button("Reload conversation") { Task { await chats.loadMessages(in: thread) } }
                            }
                        }.accessibilityElement(children: .contain)
                    }
                    Color.clear.frame(height: 1).id("latest")
                }
                .frame(maxWidth: 740, alignment: .leading)
                .padding(.horizontal, 18).padding(.vertical, 14)
                .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
            .onAppear { if !thread.messages.isEmpty { proxy.scrollTo("latest", anchor: .bottom) } }
            .onChange(of: thread.messages.last?.id) { previous, newest in
                guard newest != nil else { return }
                if previous == nil || reduceMotion { proxy.scrollTo("latest", anchor: .bottom) }
                else { withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo("latest", anchor: .bottom) } }
            }
        }
        .safeAreaBar(edge: .bottom) {
            VStack(spacing: 3) {
                if documents.isUploading {
                    ProgressView("Adding your document…").font(.footnote)
                }
                composer
            }
            .padding(.horizontal, 12).padding(.vertical, 6)
        }
        .background(themes.workspacePaper(scheme))
        .sheet(item: $selectedReading) { DocumentPreviewView(document: $0) }
    }

    private var composer: some View {
        GlassEffectContainer(spacing: 5) {
            HStack(alignment: .bottom, spacing: 9) {
                if course != nil {
                    Button {
                        writing = false
                        addDocuments()
                    } label: {
                        Image(systemName: "plus").frame(minWidth: 32, minHeight: 32)
                    }
                    .buttonStyle(.glass).buttonBorderShape(.circle)
                    .accessibilityLabel("Add documents")
                    .accessibilityIdentifier("composer-add")
                }
                HStack(alignment: .bottom, spacing: 4) {
                    TextField(typeSize.isAccessibilitySize ? "Ask…" : "Ask your class…", text: Binding(get: { thread.draft }, set: { chats.setDraft($0, in: thread) }),
                              axis: .vertical)
                        .accessibilityLabel("Ask your class")
                        .accessibilityIdentifier("class-question")
                        .focused($writing).lineLimit(1...5).font(.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.leading, 16).padding(.vertical, 12)
                    Button {
                        writing = false
                        Task { await chats.send(in: thread, course: course) }
                    } label: {
                        Image(systemName: "arrow.up.circle.fill").font(.title)
                            .foregroundStyle(canSend ? themes.workspaceAccent(scheme) : .secondary)
                            .frame(minWidth: 44, minHeight: 44)
                    }
                    .buttonStyle(.plain).disabled(!canSend)
                    .accessibilityLabel("Send question")
                }
                .glassEffect(.regular, in: .rect(cornerRadius: 24))
            }
        }
        .frame(maxWidth: 740)
    }

    @ViewBuilder private var classStart: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let theme = themes.selectedTheme {
                ThemeArtwork(theme: theme, ratio: 3.5).clipShape(.rect(cornerRadius: 14))
            }
            if course != nil, readings.isEmpty, !documents.isLoading, documents.error == nil {
                Text("Add your first reading").font(.system(.largeTitle, design: .serif).weight(.medium))
                    .accessibilityAddTraits(.isHeader)
                Text("Choose lecture notes, handouts or an assigned reading for this class.")
                    .foregroundStyle(.secondary)
                Button("Add documents", systemImage: "doc.badge.plus", action: addDocuments)
                    .buttonStyle(.borderedProminent).controlSize(.large)
            } else {
                Text("Ask your readings").font(.system(.largeTitle, design: .serif).weight(.medium))
                    .accessibilityAddTraits(.isHeader)
                if let error = documents.error, readings.isEmpty {
                    Text(error).font(.callout).foregroundStyle(.secondary)
                    Button("Reload documents") { Task { await documents.fetchDocuments() } }
                } else if documents.isLoading && readings.isEmpty {
                    ProgressView("Opening readings").font(.subheadline)
                } else if course != nil, !readings.isEmpty {
                    Text("Sources (\(readings.count))").font(.headline)
                    ForEach(readings.prefix(3)) { reading in
                        Button { selectedReading = reading } label: {
                            HStack(spacing: 10) {
                                Image(systemName: "doc.text").foregroundStyle(themes.workspaceAccent(scheme))
                                Text(reading.filename).lineLimit(typeSize.isAccessibilitySize ? nil : 2).multilineTextAlignment(.leading)
                                Spacer()
                                Image(systemName: "chevron.forward").font(.caption).foregroundStyle(.secondary)
                            }
                            .frame(minHeight: 44).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityHint("Opens the original document")
                        Divider()
                    }
                }
            }
            let recent = Array(chats.history(for: course?.id).prefix(3))
            if showRecentChats, !recent.isEmpty {
                Text("Recent chats").font(.headline).padding(.top, 10)
                ForEach(recent) { session in
                    Button { openSession(session) } label: {
                        HStack {
                            Image(systemName: "bubble.left").foregroundStyle(.secondary)
                            Text(session.name).lineLimit(typeSize.isAccessibilitySize ? nil : 2).multilineTextAlignment(.leading)
                            Spacer()
                            Image(systemName: "chevron.forward").font(.caption).foregroundStyle(.secondary)
                        }.frame(minHeight: 44).contentShape(Rectangle())
                    }.buttonStyle(.plain)
                    Divider()
                }
            }
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Message Bubble

struct MessageBubble: View {
    let message: Message
    @State private var expandedCitation: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var isQuestion: Bool { message.role == .user }

    var body: some View {
        VStack(alignment: isQuestion ? .trailing : .leading, spacing: 8) {
            if isQuestion {
                messageText
                    .padding(.horizontal, 15).padding(.vertical, 10)
                    .background(.tint.opacity(0.13), in: .rect(cornerRadius: 19))
                    .padding(.leading, 28)
            } else {
                messageText
                if let citations = message.citations, !citations.isEmpty {
                    CitationsView(citations: citations, expandedCitation: $expandedCitation)
                        .padding(.top, 4)
                }
            }
            if let date = Date.studyTimestamp(message.timestamp) {
                Text(date.formatted(date: Calendar.current.isDateInToday(date) ? .omitted : .abbreviated, time: .shortened))
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: isQuestion ? .trailing : .leading)
    }

    private var messageText: some View {
        Text(message.attributedContent)
            .environment(\.openURL, OpenURLAction { url in
                let id = url.lastPathComponent
                guard url.scheme == "ragscholar-source",
                      message.citations?.contains(where: { $0.id == id }) == true else { return .discarded }
                withAnimation(reduceMotion ? nil : .default) { expandedCitation = id }
                return .handled
            })
            .textSelection(.enabled)
            .font(.body)
            .foregroundStyle(.primary)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: - Citations View

struct CitationsView: View {
    let citations: [Citation]

    @Binding var expandedCitation: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Sources")
                .font(.footnote.weight(.semibold))
                .foregroundStyle(.secondary)

            ForEach(citations) { citation in
                CitationCard(
                    citation: citation,
                    isExpanded: expandedCitation == citation.id,
                    onTap: {
                        withAnimation(reduceMotion ? nil : .default) {
                            expandedCitation = expandedCitation == citation.id ? nil : citation.id
                        }
                        HapticManager.shared.impact(.light)
                    }
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct CitationCard: View {
    let citation: Citation
    let isExpanded: Bool
    let onTap: () -> Void

    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var originalURL: URL?
    @State private var showOriginal = false
    @State private var opening = false
    @State private var openError: String?

    private var originalLabel: String {
        if let page = citation.page, citation.source.lowercased().hasSuffix(".pdf") {
            return "View PDF page \(page)"
        }
        return "Open original file"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: onTap) {
                HStack {
                    Text("[\(citation.id)]")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.tint)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(citation.source)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(.primary)
                            .lineLimit(typeSize.isAccessibilitySize ? nil : 2)
                        if let page = citation.page {
                            Text("Page \(page)").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(isExpanded ? "Expanded" : "Collapsed")

            if isExpanded {
                Text(citation.preview)
                    .font(.callout)
                    .foregroundStyle(.primary)
                    .lineLimit(nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.vertical, 6)
                if let id = citation.documentId {
                    Button {
                        Task {
                            opening = true
                            defer { opening = false }
                            do {
                                originalURL = try await DocumentManager.shared.downloadAndCacheDocument(documentId: id)
                                openError = nil
                                showOriginal = true
                            } catch { openError = "The original file could not be opened." }
                        }
                    }
                    label: {
                        Label(opening ? "Opening…" : originalLabel, systemImage: "doc.text.magnifyingglass")
                            .font(.subheadline.weight(.semibold)).frame(minHeight: 44)
                    }
                    .buttonStyle(.borderless)
                    .disabled(opening)
                    if let openError { Text(openError).font(.caption) }
                }
            }
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: 12)
                .fill(.secondary.opacity(0.09))
        )
        .sheet(isPresented: $showOriginal) {
            if let originalURL {
                NavigationStack {
                    OriginalDocumentPreview(url: originalURL, page: citation.page, quote: citation.preview)
                        .navigationTitle(citation.source)
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .confirmationAction) {
                                Button("Done") { showOriginal = false }
                            }
                        }
                }
            }
        }
    }
}
