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
        VStack(spacing: 0) {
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
            if documents.isUploading { ProgressView("Adding your document…").font(.footnote).padding(.vertical, 4) }
            Divider()
            HStack(alignment: .bottom, spacing: 9) {
                if course != nil {
                    Button { writing = false; addDocuments() } label: {
                        Image(systemName: "plus").font(.title3).frame(width: 44, height: 44)
                            .background(.quaternary, in: Circle())
                    }
                    .accessibilityLabel("Add documents").accessibilityIdentifier("composer-add")
                }
                HStack(alignment: .bottom, spacing: 6) {
                    TextField("Ask your class…", text: Binding(get: { thread.draft }, set: { chats.setDraft($0, in: thread) }),
                              axis: .vertical)
                        .accessibilityLabel("Ask your class")
                        .accessibilityIdentifier("class-question")
                        .focused($writing).lineLimit(1...5).font(.body)
                        .padding(.leading, 14).padding(.vertical, 11)
                    Spacer(minLength: 0)
                    Button {
                        writing = false
                        Task { await chats.send(in: thread, course: course) }
                    } label: {
                        Image(systemName: "arrow.up.circle.fill").font(.title)
                            .foregroundStyle(canSend ? themes.workspaceAccent(scheme) : .secondary)
                            .frame(width: 44, height: 44)
                    }
                    .disabled(!canSend).accessibilityLabel("Send question")
                }
                .background(.background.opacity(0.7), in: RoundedRectangle(cornerRadius: 22))
                .overlay { RoundedRectangle(cornerRadius: 22).strokeBorder(.primary.opacity(0.16)) }
            }
            .frame(maxWidth: 740)
            .padding(.horizontal, 12).padding(.vertical, 8)
        }
        .background(themes.workspacePaper(scheme))
        .sheet(item: $selectedReading) { DocumentPreviewView(document: $0) }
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
                                Text(reading.filename).lineLimit(2).multilineTextAlignment(.leading)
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
                            Text(session.name).lineLimit(2).multilineTextAlignment(.leading)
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
    @ObservedObject private var themeManager = ThemeManager.shared
    let message: Message
    @State private var expandedCitation: String?
    @Environment(\.colorScheme) var colorScheme

    private var userGradient: LinearGradient {
        LinearGradient(
            colors: themeManager.selectedTheme.map { [$0.accent(.light), $0.accent(.light)] }
                ?? [Color(red: 0.43, green: 0.37, blue: 0.99), Color(red: 0.62, green: 0.47, blue: 1)],
            startPoint: .leading,
            endPoint: .trailing
        )
    }

    private var assistantGradient: LinearGradient {
        LinearGradient(
            colors: colorScheme == .dark ?
                [Color.white.opacity(0.1), Color.white.opacity(0.08)] :
                [Color(red: 0.95, green: 0.95, blue: 0.97), Color(red: 0.93, green: 0.93, blue: 0.95)],
            startPoint: .leading,
            endPoint: .trailing
        )
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if message.role == .user {
                Spacer()
            }

            VStack(alignment: message.role == .user ? .trailing : .leading, spacing: 8) {
                // Message Content
                Text(message.attributedContent)
                    .environment(\.openURL, OpenURLAction { url in
                        let id = url.lastPathComponent
                        guard url.scheme == "ragscholar-source",
                              message.citations?.contains(where: { $0.id == id }) == true else { return .discarded }
                        withAnimation { expandedCitation = id }
                        return .handled
                    })
                    .textSelection(.enabled)
                    .font(.system(size: 16))
                    .foregroundColor(message.role == .user ? .white : (colorScheme == .dark ? .white : .black))
                    .padding(16)
                    .background(
                        RoundedRectangle(cornerRadius: 20)
                            .fill(message.role == .user ? userGradient : assistantGradient)
                    )
                    .frame(maxWidth: 300, alignment: message.role == .user ? .trailing : .leading)

                // Timestamp
                if let date = Date.studyTimestamp(message.timestamp) {
                    Text(date.formatted(date: Calendar.current.isDateInToday(date) ? .omitted : .abbreviated, time: .shortened))
                        .font(.system(size: 12))
                        .foregroundColor(colorScheme == .dark ? .white.opacity(0.5) : .black.opacity(0.5))
                }

                // Citations (for assistant messages only)
                if message.role == .assistant, let citations = message.citations, !citations.isEmpty {
                    CitationsView(citations: citations, expandedCitation: $expandedCitation)
                }
            }

            if message.role == .assistant {
                Spacer()
            }
        }
    }


}

// MARK: - Citations View

struct CitationsView: View {
    let citations: [Citation]

    @Binding var expandedCitation: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Sources")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(.secondary)

            ForEach(citations) { citation in
                CitationCard(
                    citation: citation,
                    isExpanded: expandedCitation == citation.id,
                    onTap: {
                        withAnimation {
                            expandedCitation = expandedCitation == citation.id ? nil : citation.id
                        }
                        HapticManager.shared.impact(.light)
                    }
                )
            }
        }
        .frame(maxWidth: 300) // Simplified from UIScreen.main.bounds.width * 0.75
    }
}

struct CitationCard: View {
    let citation: Citation
    let isExpanded: Bool
    let onTap: () -> Void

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
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(.primary)
                            .lineLimit(2)
                        if let page = citation.page {
                            Text("Page \(page)").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .frame(minHeight: 36)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(isExpanded ? "Expanded" : "Collapsed")

            if isExpanded {
                Text(citation.preview)
                    .font(.system(size: 12))
                    .foregroundStyle(.primary)
                    .lineLimit(nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
                if let id = citation.documentId {
                    Button(opening ? "Opening…" : originalLabel) {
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
