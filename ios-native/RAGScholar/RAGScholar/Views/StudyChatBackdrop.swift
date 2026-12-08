import SwiftUI

/// The palette fills the workspace. The print and moving details live behind the transcript.
struct StudyChatBackdrop: View {
    let theme: StudyTheme?
    let quiet: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.scenePhase) private var phase
    @State private var visible = false

    var body: some View {
        ZStack(alignment: .topTrailing) {
            (theme?.paper ?? Color(uiColor: .systemBackground)).ignoresSafeArea()
            if let theme, theme.id != "classic", contrast != .increased {
                GeometryReader { space in
                    let height = min(space.size.height * 0.8, quiet ? 242 : 330)
                    let width = min(space.size.width * 0.94, 580)
                    ZStack {
                        Image("Theme-" + theme.id)
                            .resizable().scaledToFill()
                            .frame(width: width, height: height, alignment: .center).clipped()
                            .opacity(quiet ? 0.22 : 0.62)
                            .mask(LinearGradient(stops: [.init(color: .clear, location: 0),
                                                        .init(color: .black.opacity(0.35), location: 0.33),
                                                        .init(color: .black, location: 0.76)],
                                                 startPoint: .leading, endPoint: .trailing))
                            .mask(LinearGradient(stops: [.init(color: .black, location: 0.1),
                                                        .init(color: .black.opacity(0.8), location: 0.48),
                                                        .init(color: .clear, location: 1)],
                                                 startPoint: .top, endPoint: .bottom))
                        if theme.id == "blossom" || theme.id == "space" {
                            if reduceMotion || phase != .active || !visible {
                                marks(theme, time: 0)
                            } else {
                                TimelineView(.animation(minimumInterval: 1.0 / 15)) { frame in
                                    marks(theme, time: frame.date.timeIntervalSinceReferenceDate)
                                }
                            }
                        }
                    }
                    .frame(width: width, height: height)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                }
            }
        }
        .clipped().allowsHitTesting(false).accessibilityHidden(true)
        .onAppear { visible = true }
        .onDisappear { visible = false }
    }

    private func marks(_ theme: StudyTheme, time: TimeInterval) -> some View {
        Canvas { context, size in
            for index in 0..<8 {
                let seed = Double(index)
                let start = (seed * 0.618 + 0.21).truncatingRemainder(dividingBy: 1)
                if theme.id == "blossom" {
                    let t = (time / (11.0 + seed * 1.35) + start).truncatingRemainder(dividingBy: 1)
                    let x = (0.62 + start * 0.38 - 0.31 * t + 0.045 * sin(t * 9 + seed)) * size.width
                    let y = (0.04 + 0.9 * t) * size.height
                    var brush = context
                    brush.opacity = min(1, min(t, 1-t) * 7) * (quiet ? 0.56 : 0.83)
                    brush.translateBy(x: x, y: y)
                    brush.rotate(by: .radians(seed * 1.8 + sin(t * 8 + seed) * 1.2))
                    let scale = 0.56 + 0.14 * Double(index % 4)
                    brush.scaleBy(x: scale * (0.65 + 0.35 * cos(t * 8)), y: scale)
                    brush.fill(Self.petal, with: .color(index.isMultiple(of: 2) ? theme.accent : Color(red: 0.93, green: 0.57, blue: 0.65)))
                } else {
                    let x = (0.45 + 0.51 * start) * size.width
                    let y = (0.06 + 0.64 * (seed * 0.371).truncatingRemainder(dividingBy: 1)) * size.height
                    let radius = 1.2 + Double(index % 3) * 0.4
                    var brush = context
                    brush.opacity = (0.4 + 0.23 * sin(time * 0.62 + seed * 2.6)) * (quiet ? 0.55 : 1)
                    brush.fill(Path(ellipseIn: CGRect(x: x, y: y, width: radius * 2, height: radius * 2)),
                               with: .color(theme.accent))
                }
            }
        }
    }

    private static let petal = Path { path in
        path.move(to: CGPoint(x: 0, y: 5))
        path.addQuadCurve(to: CGPoint(x: -1.5, y: -4), control: CGPoint(x: -6.5, y: -1))
        path.addLine(to: CGPoint(x: 0, y: -2.6))
        path.addQuadCurve(to: CGPoint(x: 3, y: -4), control: CGPoint(x: 2, y: -5.3))
        path.addQuadCurve(to: CGPoint(x: 0, y: 5), control: CGPoint(x: 5.4, y: 0))
        path.closeSubpath()
    }
}
