import SwiftUI

struct RewardsPopupView: View {
    @EnvironmentObject private var themes: ThemeManager
    @EnvironmentObject private var rewards: RewardsManager
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @State private var selectedTab = 0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Picker("View", selection: $selectedTab) {
                        Text("Achievements").tag(0)
                        Text("Themes").tag(1)
                    }
                    .pickerStyle(.segmented)

                    if selectedTab == 0 {
                        if let stats = rewards.userStats {
                            Text("\(stats.totalPoints) points earned")
                                .font(.system(.title, design: .serif).weight(.medium))
                                .accessibilityAddTraits(.isHeader)
                        }
                        achievements("In progress", rewards.lockedAchievements)
                        achievements("Unlocked", rewards.unlockedAchievements)
                        Button("Enable achievement notifications") { rewards.requestNotificationPermissions() }
                            .font(.subheadline).frame(minHeight: 44)
                    } else {
                        ThemeShopView()
                    }
                }
                .frame(maxWidth: 640, alignment: .leading)
                .padding().frame(maxWidth: .infinity)
            }
            .background(themes.workspacePaper(scheme))
            .navigationTitle("Study progress")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") { dismiss() }.labelStyle(.iconOnly)
                }
            }
            .task {
                await rewards.fetchAchievements()
                await rewards.fetchUserStats()
            }
        }
    }

    @ViewBuilder private func achievements(_ title: LocalizedStringKey, _ items: [Achievement]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text(title).font(.headline).accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(items) { item in
                        if item.id != items.first?.id { Divider() }
                        HStack(alignment: .top, spacing: 12) {
                            Image(systemName: item.icon)
                                .font(.title3).foregroundStyle(.tint)
                                .frame(width: 36, height: 36)
                                .background(.tint.opacity(0.10), in: .circle)
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 4) {
                                Text(item.name).font(.headline)
                                Text(item.description).font(.subheadline).foregroundStyle(.secondary)
                                if !item.isUnlocked {
                                    Text(item.progressText).font(.caption)
                                    ProgressView(value: min(1, max(0, item.progressPercentage)))
                                }
                            }
                            Spacer(minLength: 0)
                            Text("+\(item.points)").font(.subheadline.weight(.semibold))
                                .foregroundStyle(.tint)
                                .accessibilityLabel("\(item.points) points")
                        }
                        .padding(.vertical, 12)
                        .accessibilityElement(children: .combine)
                    }
                }
                .padding(.horizontal, 14)
                .background(.background.secondary, in: .rect(cornerRadius: 16))
            }
        }
    }
}

#Preview {
    RewardsPopupView()
        .environmentObject(RewardsManager.shared)
        .environmentObject(ThemeManager.shared)
}
