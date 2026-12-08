import SwiftUI

struct ThemeArtwork: View {
    let theme: StudyTheme
    var course: UserClass? = nil
    var ratio: CGFloat = 2.5

    var body: some View {
        Color.clear
            .aspectRatio(ratio, contentMode: .fit)
            .overlay {
                GeometryReader { bounds in
                    let size = bounds.size
                    let subject = course?.artwork.map { "Course-" + $0.rawValue }
                    if let subject, theme.id != "classic" {
                        let gap: CGFloat = 3
                        let available = max(0, size.width - gap)
                        let classWidth = (available * 0.64).rounded()
                        HStack(spacing: gap) {
                            panel(subject, width: classWidth, height: size.height)
                            panel("Theme-" + theme.id, width: available - classWidth, height: size.height)
                        }
                        .background(Color(uiColor: .systemBackground))
                    } else {
                        panel(subject ?? "Theme-" + theme.id, width: size.width, height: size.height)
                    }
                }
            }
            .clipped()
            .accessibilityHidden(true)
    }

    private func panel(_ name: String, width: CGFloat, height: CGFloat) -> some View {
        Image(name).resizable().scaledToFill()
            .frame(width: width, height: height)
            .clipped()
    }
}

struct ThemeShopView: View {
    @EnvironmentObject private var manager: ThemeManager
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var preview: StudyTheme?

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            if let error = manager.storeError {
                ContentUnavailableView {
                    Label("Themes unavailable", systemImage: "wifi.exclamationmark")
                } description: { Text(error) } actions: { Button("Try again") { manager.retry() } }
            } else if let wallet = manager.wallet,
                      let picked = StudyTheme.catalogue.first(where: { $0.id == wallet.active }) {
                LabeledContent("Study themes") {
                    Label("\(wallet.remaining) points", systemImage: "sparkle").font(.subheadline.weight(.medium))
                }
                .font(.headline)
                .accessibilityElement(children: .combine)

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top),
                                          count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 16) {
                    ForEach(StudyTheme.catalogue) { theme in
                        Button {
                            preview = theme
                        } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                ThemeArtwork(theme: theme, ratio: 1.85)
                                    .clipShape(.rect(cornerRadius: 12))
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 12).strokeBorder(
                                            picked.id == theme.id ? picked.accent : .clear, lineWidth: 2)
                                    }
                                Text(theme.name).font(.headline)
                                if picked.id == theme.id {
                                    Label("In use", systemImage: "checkmark.circle.fill")
                                        .font(.caption.weight(.medium)).foregroundStyle(.secondary)
                                } else {
                                    Text(status(theme, wallet)).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Preview \(theme.name), \(status(theme, wallet))")
                        .accessibilityAddTraits(picked.id == theme.id ? .isSelected : [])
                    }
                }
                Divider()
                DisclosureGroup("How to earn points") {
                    VStack(spacing: 10) {
                        LabeledContent("Create your first class", value: "\(StudyThemeWallet.awards["create_class"] ?? 0)")
                        LabeledContent("Upload your first document", value: "\(StudyThemeWallet.awards["upload_document"] ?? 0)")
                        LabeledContent("Start your first chat", value: "\(StudyThemeWallet.awards["first_chat"] ?? 0)")
                    }
                    .font(.subheadline).padding(.vertical, 10)
                }
                .font(.subheadline)
                .tint(manager.workspaceAccent)
            } else {
                ProgressView("Loading your themes…").frame(maxWidth: .infinity).padding(.vertical, 32)
            }
        }
        .frame(maxWidth: 640, alignment: .leading)
        .sheet(item: $preview) { theme in
            StudyThemePreview(theme: theme)
                .presentationDetents(typeSize.isAccessibilitySize ? [.large] : [.medium, .large])
                .presentationDragIndicator(.visible)
        }
    }

    private func status(_ theme: StudyTheme, _ wallet: StudyThemeWallet) -> String {
        if wallet.active == theme.id { return "In use" }
        if theme.price == 0 { return "Included" }
        if wallet.owned.contains(theme.id) { return "Unlocked" }
        return "\(theme.price) points"
    }

}

private struct StudyThemePreview: View {
    let theme: StudyTheme
    @EnvironmentObject private var manager: ThemeManager
    @EnvironmentObject private var classes: ClassManager
    @Environment(\.dismiss) private var dismiss
    @State private var saving = false
    @State private var notice: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ThemeArtwork(theme: theme, course: classes.activeClass, ratio: 2.4).clipShape(.rect(cornerRadius: 16))
                    Text(theme.name).font(.system(.title, design: .serif).weight(.medium))
                        .accessibilityAddTraits(.isHeader)
                    if let course = classes.activeClass {
                        Text("Home in " + course.name).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if let wallet = manager.wallet {
                        if wallet.active == theme.id {
                            Label("Current theme", systemImage: "checkmark.circle.fill").foregroundStyle(.tint)
                        } else if !wallet.owned.contains(theme.id) && theme.price > wallet.remaining {
                            Label("Earn \(theme.price - wallet.remaining) more points to unlock", systemImage: "lock")
                        } else {
                            let owned = theme.price == 0 || wallet.owned.contains(theme.id)
                            Button {
                                saving = true
                                Task {
                                    defer { saving = false }
                                    do { try await manager.choose(theme.id); dismiss() }
                                    catch { notice = error.localizedDescription }
                                }
                            } label: {
                                Text(saving ? "Saving…" : owned ? "Use this theme" : "Unlock for \(theme.price) points")
                                    .foregroundStyle(Color(uiColor: .systemBackground))
                                    .frame(minHeight: 30)
                            }
                            .buttonStyle(.glassProminent).controlSize(.large)
                            .tint(Color(uiColor: .label)).disabled(saving)
                            .accessibilityLabel(owned ? "Use \(theme.name)" : "Unlock \(theme.name) for \(theme.price) points")
                        }
                    }
                    if let notice { Text(notice).font(.footnote).accessibilityAddTraits(.updatesFrequently) }
                }
                .padding().frame(maxWidth: 560, alignment: .leading).frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemBackground))
            .tint(theme.accent)
            .navigationTitle("Theme preview").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly)
                }
            }
        }
    }
}
