import SwiftUI

struct ThemeShopView: View {
    @ObservedObject private var manager = ThemeManager.shared
    @Environment(\.colorScheme) private var scheme
    @State private var pending: String?
    @State private var notice: String?
    @State private var previewID: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Workspace themes").font(.title2.bold())
            Text("Preview a theme before spending points. Each unlock is yours on web and iPhone.")
                .font(.subheadline).foregroundStyle(.secondary)
            if let error = manager.storeError {
                Text(error).font(.callout)
            } else if let wallet = manager.wallet {
                if let preview = StudyTheme.catalogue.first(where: { $0.id == (previewID ?? wallet.active) }) {
                    previewPanel(preview)
                }
                ForEach(StudyTheme.catalogue) { theme in
                    Divider()
                    themeRow(theme, wallet: wallet)
                }
                if let notice { Text(notice).font(.footnote).accessibilityLabel(notice) }
            } else {
                ProgressView("Loading your themes…")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func previewPanel(_ theme: StudyTheme) -> some View {
        let accent = theme.accent(scheme)
        return VStack(alignment: .leading, spacing: 10) {
            Text("\(theme.name) preview").font(.caption.weight(.semibold))
            HStack(spacing: 12) {
                Image(systemName: "book").font(.title3)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Reading list").font(.subheadline.weight(.semibold))
                    Capsule().fill(accent.opacity(0.45)).frame(width: 120, height: 2)
                    Capsule().fill(accent.opacity(0.45)).frame(width: 82, height: 2)
                }
                Spacer()
            }
            .padding(10).background(accent.opacity(0.09))
            .overlay(alignment: .leading) { Rectangle().fill(accent).frame(width: 3) }
            .accessibilityHidden(true)
        }
        .padding(14).foregroundStyle(accent)
        .background(theme.paper(scheme), in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(accent.opacity(0.45)))
    }

    private func previewButton(_ theme: StudyTheme, owned: Bool, active: Bool) -> some View {
        Button { previewID = theme.id } label: {
            HStack(spacing: 12) {
                swatch(theme)
                themeName(theme, owned: owned)
            }
            .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Preview \(theme.name)")
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private func themeRow(_ theme: StudyTheme, wallet: StudyThemeWallet) -> some View {
        let active = wallet.active == theme.id
        let owned = theme.price == 0 || wallet.owned.contains(theme.id)
        let needed = theme.price - wallet.remaining
        let label = active ? "In use" : owned ? "Apply" : needed > 0 ? "Need \(needed) more" : "Unlock"
        return ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) {
                previewButton(theme, owned: owned, active: theme.id == (previewID ?? wallet.active))
                Spacer(minLength: 8)
                action(theme, label: label, disabled: active || (!owned && needed > 0))
            }
            VStack(alignment: .leading, spacing: 8) {
                previewButton(theme, owned: owned, active: theme.id == (previewID ?? wallet.active))
                action(theme, label: label, disabled: active || (!owned && needed > 0))
            }
        }
    }

    private func swatch(_ theme: StudyTheme) -> some View {
        Image(systemName: "text.alignleft").font(.system(size: 17, weight: .semibold))
            .foregroundStyle(theme.accent(scheme))
            .frame(width: 44, height: 44).background(theme.paper(scheme), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(theme.accent(scheme).opacity(0.4)))
            .accessibilityHidden(true)
    }

    private func themeName(_ theme: StudyTheme, owned: Bool) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(theme.name).font(.headline)
            Text(owned ? (theme.price == 0 ? "Included" : "Unlocked") : "\(theme.price) points")
                .font(.caption).foregroundStyle(.secondary)
        }
        .fixedSize(horizontal: true, vertical: false)
    }

    @ViewBuilder
    private func action(_ theme: StudyTheme, label: String, disabled: Bool) -> some View {
        if disabled {
            HStack(spacing: 4) {
                if manager.wallet?.active == theme.id { Image(systemName: "checkmark") }
                Text(label)
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(.secondary)
            .accessibilityLabel("\(theme.name), \(label)")
        } else {
            Button(pending == theme.id ? "Saving…" : label) {
                pending = theme.id
                notice = nil
                Task {
                    do {
                        try await manager.choose(theme.id)
                        previewID = nil
                        notice = "\(theme.name) applied."
                    } catch { notice = error.localizedDescription }
                    pending = nil
                }
            }
            .buttonStyle(.bordered).tint(manager.workspaceAccent(scheme))
            .disabled(pending != nil)
            .accessibilityLabel(label == "Unlock" ? "Unlock \(theme.name) for \(theme.price) points" : "Apply \(theme.name)")
            .fixedSize(horizontal: true, vertical: false)
        }
    }
}
