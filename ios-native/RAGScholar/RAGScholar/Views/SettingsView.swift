import SwiftUI
import FirebaseAuth

struct SettingsView: View {
    @EnvironmentObject private var auth: AuthenticationManager
    @EnvironmentObject private var themes: ThemeManager
    @Environment(\.dismiss) private var dismiss
    @State private var reader = false
    @AppStorage("userTimezone") private var timeZone = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    NavigationLink {
                        AccountPreferences()
                    } label: {
                        HStack(spacing: 13) {
                            let name = auth.user?.displayName ?? auth.user?.email?.components(separatedBy: "@").first ?? "Account"
                            Text(String(name.prefix(1)).uppercased()).font(.system(.title3, design: .serif))
                                .foregroundStyle(.primary)
                                .frame(width: 42, height: 42)
                                .background(Color(uiColor: .tertiarySystemFill), in: Circle())
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(name).font(.headline)
                                if let email = auth.user?.email {
                                    ViewThatFits(in: .horizontal) {
                                        Text(email).fixedSize(horizontal: true, vertical: false)
                                        Text("Account details")
                                    }
                                    .font(.subheadline).foregroundStyle(.secondary)
                                }
                            }
                        }.padding(.vertical, 4)
                    }
                }

                Section("Appearance") {
                    NavigationLink {
                        ScrollView {
                            ThemeShopView().padding().frame(maxWidth: .infinity)
                        }
                        .background(Color(uiColor: .systemGroupedBackground))
                        .scrollContentBackground(.hidden)
            .background(themes.workspacePaper.ignoresSafeArea())
            .navigationTitle("Themes")
                        .navigationBarTitleDisplayMode(.inline)
                    } label: {
                        HStack(spacing: 14) {
                            if let theme = themes.selectedTheme {
                                ThemeArtwork(theme: theme, ratio: 76.0 / 52.0)
                                    .frame(width: 76, height: 52).clipShape(.rect(cornerRadius: 8))
                                    .accessibilityHidden(true)
                            }
                            VStack(alignment: .leading, spacing: 3) {
                                Text("Themes")
                                if let theme = themes.selectedTheme { Text(theme.name).font(.subheadline).foregroundStyle(.secondary) }
                            }
                        }.padding(.vertical, 3)
                    }
                    Picker(selection: $themes.appearance) {
                        ForEach(StudyAppearance.allCases) { style in Text(style.name).tag(style) }
                    } label: {
                        Label("Display", systemImage: "circle.lefthalf.filled")
                    }
                }

                Section("Study") {
                    NavigationLink { StudyAllowanceView() } label: { Label("Study allowance", systemImage: "chart.bar") }
                    Button { reader = true } label: { Label("Document reader", systemImage: "book.pages") }
                        .foregroundStyle(.primary)
                    NavigationLink {
                        StudyTimeZonePicker(selection: $timeZone)
                    } label: {
                        LabeledContent {
                            Text(timeZone.isEmpty ? "Device" : timeZone.replacingOccurrences(of: "_", with: " "))
                        } label: { Label("Time zone", systemImage: "clock") }
                    }
                }
                Section {
                    NavigationLink { StudyHelpView() } label: { Label("Using RAG Scholar", systemImage: "questionmark.circle") }
                    NavigationLink {
                        List {
                            ForEach(["Themes", "Classes"], id: \.self) { group in
                                Section(group) {
                                    ForEach(StudyArtworkSource.catalogue.filter { $0.group == group }) { art in
                                        Link(destination: art.url) {
                                            VStack(alignment: .leading, spacing: 4) {
                                                Text(art.label).font(.headline).foregroundStyle(.primary)
                                                Text(art.title).font(.subheadline)
                                                Text(art.credit).font(.footnote).foregroundStyle(.secondary)
                                            }.padding(.vertical, 3)
                                        }
                                    }
                                }
                            }
                        }.navigationTitle("Artwork credits")
                    } label: { Label("Artwork credits", systemImage: "photo") }
                    Link(destination: studyPrivacyURL) { Label("Privacy and support", systemImage: "hand.raised") }
                        .foregroundStyle(.primary)
                    if LocalDevelopment.enabled {
                        NavigationLink { DevelopmentServiceSettings() } label: { Label("Development service", systemImage: "wrench") }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .task(id: auth.user?.uid) {
                guard let uid = auth.user?.uid else { return }
                let original = timeZone
                guard let saved = try? await APIService.shared.getAPISettings(),
                      !Task.isCancelled, auth.user?.uid == uid, timeZone == original,
                      let zone = saved.timezone, zone.isEmpty || TimeZone(identifier: zone) != nil else { return }
                timeZone = zone
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .sheet(isPresented: $reader) { NotebookReaderView(canDismiss: true) }
        }
        .tint(themes.workspaceAccent)
        .preferredColorScheme(themes.appearance.scheme)
    }
}

private let studyPrivacyURL = URL(string: "https://ragscholar.nikolaitennant.com/reader-privacy.html")!

private struct AccountPreferences: View {
    @EnvironmentObject private var auth: AuthenticationManager
    @State private var notice: String?
    @State private var password = ""
    @State private var deleting = false
    @State private var confirmingSignOut = false
    @State private var busy = false

    var body: some View {
        Form {
            if let email = auth.user?.email {
                Section("Sign-in") {
                    LabeledContent("Email", value: email)
                    Button("Send password reset email") {
                        busy = true
                        Task {
                            defer { busy = false }
                            do { try await auth.resetPassword(email: email); notice = "Password reset email sent to \(email)." }
                            catch { notice = "Couldn’t send the reset email. Try again." }
                        }
                    }
                }
            }
            if let notice { Text(notice).font(.callout).accessibilityAddTraits(.updatesFrequently) }
            Section { Button("Sign out") { confirmingSignOut = true } }
            Section {
                Button("Delete account", role: .destructive) { deleting = true }
            } footer: {
                Text("Deleting your account permanently removes your saved documents, classes and chats.")
            }
        }
        .navigationTitle("Account")
        .disabled(busy)
        .confirmationDialog("Sign out of RAG Scholar?", isPresented: $confirmingSignOut, titleVisibility: .visible) {
            Button("Sign out") {
                do { try auth.signOut() } catch { notice = "Couldn’t sign out. Try again." }
            }
        }
        .alert("Delete your account?", isPresented: $deleting) {
            SecureField("Current password", text: $password)
            Button("Cancel", role: .cancel) { password = "" }
            Button("Delete account", role: .destructive) {
                guard let user = auth.user else { return }
                let confirmation = password
                password = ""
                busy = true
                Task {
                    defer { busy = false }
                    do { try await ReadingNotebook.eraseAccount(user, password: confirmation) }
                    catch { notice = "Deletion could not finish. Check your password and connection, then try again." }
                }
            }.disabled(password.isEmpty)
        } message: { Text("Enter your password to delete your sign-in and all saved study material.") }
    }
}

private struct StudyAllowanceView: View {
    @EnvironmentObject private var auth: AuthenticationManager
    @State private var allowance: StudyCloudAnswers.Allowance?
    @State private var failed = false
    @State private var retry = 0
    @State private var permissionReset = false

    var body: some View {
        List {
            Section {
                if let allowance {
                    LabeledContent("Account", value: allowance.plan == "owner" ? "Owner" : "Student")
                    meter("Answers remaining", allowance.answersRemaining, allowance.answersPerDay)
                    meter("Requests remaining", allowance.requestsRemaining, allowance.requestsPerDay)
                } else if LocalDevelopment.usesFirebaseEmulators {
                    Text("Live allowances are available when using the hosted study service.")
                } else if failed {
                    Text("Couldn’t load your allowance.").foregroundStyle(.secondary)
                    Button("Try again") { retry += 1 }
                } else if auth.user != nil { ProgressView("Checking your allowance…") }
                else { Text("Sign in to see your allowance.") }
            } header: { Text("Today") } footer: { Text("Daily allowances reset at midnight UTC.") }
            if let uid = auth.user?.uid {
                Section {
                    Button(permissionReset ? "Permission reset" : "Ask before sharing with OpenAI again") {
                        UserDefaults.standard.removeObject(forKey: StudyCloudAnswers.permissionKey(uid))
                        permissionReset = true
                    }.disabled(permissionReset)
                    Link("Privacy and data use", destination: studyPrivacyURL)
                } header: { Text("Study chat") } footer: {
                    Text("RAG Scholar searches your class material for passages that support an answer. Open a citation to check the original page.")
                }
            }
        }
        .navigationTitle("Study allowance")
        .task(id: "\(auth.user?.uid ?? "")-\(retry)") {
            allowance = nil
            failed = false
            guard !LocalDevelopment.usesFirebaseEmulators, let user = auth.user else { return }
            let result = try? await StudyCloudAnswers.allowance(for: user)
            guard !Task.isCancelled, auth.user?.uid == user.uid else { return }
            allowance = result
            failed = result == nil
        }
    }

    private func meter(_ label: String, _ remaining: Int, _ limit: Int) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            LabeledContent(label, value: "\(remaining) of \(limit)")
            ProgressView(value: Double(max(0, min(remaining, limit))), total: Double(max(1, limit)))
                .accessibilityHidden(true)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

private struct StudyTimeZonePicker: View {
    @Binding var selection: String
    @EnvironmentObject private var auth: AuthenticationManager
    @State private var query = ""
    @State private var saving = false
    @State private var message: String?
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        List {
            if let message { Text(message).foregroundStyle(.secondary) }
            if query.isEmpty { choice("", label: "Use device time zone") }
            ForEach(TimeZone.knownTimeZoneIdentifiers.filter {
                query.isEmpty || $0.replacingOccurrences(of: "_", with: " ").localizedCaseInsensitiveContains(query)
            }, id: \.self) { zone in
                choice(zone, label: zone.replacingOccurrences(of: "_", with: " "))
            }
        }
        .disabled(saving)
        .navigationTitle("Time zone").searchable(text: $query, prompt: "Search time zones")
    }

    private func choice(_ id: String, label: String) -> some View {
        Button {
            guard let uid = auth.user?.uid else { return }
            saving = true
            message = nil
            Task {
                defer { saving = false }
                do {
                    try await APIService.shared.updateAPISettings(apiKey: nil, preferredModel: nil,
                        temperature: nil, maxTokens: nil, timezone: id)
                    guard auth.user?.uid == uid else { return }
                    selection = id
                    dismiss()
                } catch { message = "Couldn’t save your time zone. Check your connection and try again." }
            }
        } label: {
            HStack {
                Text(label).foregroundStyle(.primary)
                Spacer()
                if selection == id { Image(systemName: "checkmark") }
            }
        }
        .accessibilityAddTraits(selection == id ? .isSelected : [])
    }
}

private struct StudyHelpView: View {
    var body: some View {
        List {
            Section("Add your material") {
                Text("Tap the class name at the top to switch classes or create one. Use the plus beside your question to add lecture notes, handouts or readings to that class.")
            }
            Section("Ask a question") {
                Text("Type a question in the class workspace. Tap New chat to start another conversation, or open a previous one from the class list.")
            }
            Section("Check the answer") {
                Text("Tap a citation to open the passage it came from. If the documents don’t cover your question, try adding the relevant material.")
            }
            Link("Support", destination: studyPrivacyURL)
        }
        .navigationTitle("Using RAG Scholar")
    }
}

private struct DevelopmentServiceSettings: View {
    @AppStorage("userTimezone") private var zone = ""
    @State private var key = ""
    @State private var model = ""
    @State private var temperature = 0.0
    @State private var tokens = 2000
    @State private var hasKey = false
    @State private var usesLocalModel = false
    @State private var loaded = false
    @State private var saving = false
    @State private var notice: String?

    var body: some View {
        Form {
            if loaded {
                Section("Model") {
                    if usesLocalModel { Text("Local inference") }
                    else {
                        SecureField(hasKey ? "Replace provider key" : "Provider key", text: $key)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                    }
                    TextField("Model", text: $model).textInputAutocapitalization(.never).autocorrectionDisabled()
                    LabeledContent("Temperature", value: temperature.formatted())
                    Slider(value: $temperature, in: 0...2, step: 0.1).accessibilityLabel("Temperature")
                    Stepper("Maximum tokens · \(tokens)", value: $tokens, in: 100...16000, step: 100)
                }
                Button("Save changes") {
                    saving = true
                    Task {
                        defer { saving = false }
                        do {
                            try await APIService.shared.updateAPISettings(apiKey: key.isEmpty ? nil : key,
                                preferredModel: model, temperature: temperature, maxTokens: tokens,
                                timezone: zone.isEmpty ? TimeZone.current.identifier : zone)
                            hasKey = hasKey || !key.isEmpty
                            key = ""
                            notice = "Settings saved."
                        } catch { notice = "Couldn’t save changes. Try again." }
                    }
                }.disabled(saving || model.isEmpty)
            } else if notice == nil { ProgressView("Loading service settings…") }
            if let notice { Text(notice) }
            if !loaded && notice != nil { Button("Try again") { Task { await load() } } }
        }
        .navigationTitle("Development service").task { await load() }
    }

    private func load() async {
        notice = nil
        do {
            let value = try await APIService.shared.getAPISettings()
            hasKey = value.hasApiKey ?? false
            usesLocalModel = value.localModel ?? false
            model = value.preferredModel ?? "gpt-5-mini"
            temperature = value.temperature ?? 0
            tokens = value.maxTokens ?? 2000
            loaded = true
        } catch { notice = "Couldn’t reach the development service." }
    }
}
