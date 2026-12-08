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
                    if let scene = course?.artwork {
                        Image("Course-" + scene.rawValue)
                            .resizable().scaledToFill()
                            .frame(width: size.width, height: size.height)
                            .clipped()
                            .overlay(alignment: .trailing) {
                                if theme.id != "classic" {
                                    // Keep the course subject in focus, with a glimpse of the
                                    // selected room at its edge. This also works on a thumbnail.
                                    Image("Theme-" + theme.id)
                                        .resizable().scaledToFill()
                                        .frame(width: size.width * 0.43, height: size.height)
                                        .clipped()
                                        .mask {
                                            LinearGradient(stops: [
                                                .init(color: .clear, location: 0),
                                                .init(color: .black, location: 0.67)
                                            ], startPoint: .leading, endPoint: .trailing)
                                        }
                                }
                            }
                    } else {
                        Image("Theme-" + theme.id)
                            .resizable().scaledToFill()
                            .frame(width: size.width, height: size.height)
                    }
                }
            }
            .clipped()
            .accessibilityHidden(true)
    }
}

struct ThemeShopView: View {
    @EnvironmentObject private var manager: ThemeManager
    @EnvironmentObject private var classes: ClassManager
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
                VStack(alignment: .leading, spacing: 0) {
                    ThemeArtwork(theme: picked, course: classes.activeClass)
                    VStack(alignment: .leading, spacing: 12) {
                        Text(picked.name)
                            .font(.system(.title, design: .serif).weight(.medium))
                        Label("Current theme", systemImage: "checkmark.circle.fill")
                            .font(.subheadline.weight(.medium)).foregroundStyle(picked.accent)
                    }
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color(uiColor: .secondarySystemGroupedBackground))
                }
                .clipShape(.rect(cornerRadius: 16))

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
                                ThemeArtwork(theme: theme, course: classes.activeClass)
                                    .clipShape(.rect(cornerRadius: 9))
                                    .overlay {
                                        RoundedRectangle(cornerRadius: 9).strokeBorder(
                                            picked.id == theme.id ? picked.accent : .clear, lineWidth: 2)
                                    }
                                Text(theme.name).font(.subheadline.weight(.semibold))
                                Text(status(theme, wallet)).font(.caption).foregroundStyle(.secondary)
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
                                    .frame(minHeight: 30)
                            }
                            .buttonStyle(.glassProminent).controlSize(.large).disabled(saving)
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
