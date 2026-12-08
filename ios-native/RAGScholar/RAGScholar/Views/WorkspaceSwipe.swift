import SwiftUI

/// One horizontal recogniser owns compact navigation, including gestures that start on a button or a list row.
struct WorkspaceSwipe: UIGestureRecognizerRepresentable {
    enum Intent { case openClasses, closeClasses, enterChat, goHome }

    let drawerOpen: Bool
    let inChat: Bool
    let canOpenChat: Bool
    let direction: LayoutDirection
    let width: CGFloat
    let dragDrawer: (CGFloat) -> Void
    let finish: (Intent?) -> Void

    private var readingSign: CGFloat { direction == .leftToRight ? 1 : -1 }

    func intent(startX: CGFloat, velocity: CGPoint) -> Intent? {
        let forward = velocity.x * readingSign
        guard abs(forward) > abs(velocity.y) * 1.2 else { return nil }
        if drawerOpen { return forward < 0 ? .closeClasses : nil }
        if forward < 0 { return canOpenChat && !inChat ? .enterChat : nil }
        let leading = direction == .leftToRight ? startX : width - startX
        // In chat, swiping from the leading third opens Classes. The body retains the return to Home.
        if inChat && leading > width / 3 { return .goHome }
        return .openClasses
    }

    func makeCoordinator(converter: CoordinateSpaceConverter) -> Coordinator { Coordinator(self, converter) }

    func makeUIGestureRecognizer(context: Context) -> UIPanGestureRecognizer {
        let pan = UIPanGestureRecognizer()
        pan.maximumNumberOfTouches = 1
        pan.cancelsTouchesInView = true
        pan.delegate = context.coordinator
        return pan
    }

    func updateUIGestureRecognizer(_ pan: UIPanGestureRecognizer, context: Context) {
        context.coordinator.swipe = self
    }

    func handleUIGestureRecognizerAction(_ pan: UIPanGestureRecognizer, context: Context) {
        guard let intent = context.coordinator.intent else { return }
        let distance = pan.translation(in: pan.view).x * readingSign
        switch pan.state {
        case .changed:
            if intent == .openClasses { dragDrawer(max(0, distance)) }
            if intent == .closeClasses { dragDrawer(min(0, distance)) }
        case .ended:
            let sign: CGFloat = intent == .closeClasses || intent == .enterChat ? -1 : 1
            let travel = distance * sign
            let speed = pan.velocity(in: pan.view).x * readingSign * sign
            let committed = travel >= min(width * 0.16, 70) || (travel >= 30 && speed > 650)
            context.coordinator.intent = nil
            finish(committed ? intent : nil)
        case .cancelled, .failed:
            context.coordinator.intent = nil
            finish(nil)
        default: break
        }
    }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var swipe: WorkspaceSwipe
        var intent: Intent?
        let converter: CoordinateSpaceConverter

        init(_ swipe: WorkspaceSwipe, _ converter: CoordinateSpaceConverter) {
            self.swipe = swipe
            self.converter = converter
        }

        func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
            guard let pan = recognizer as? UIPanGestureRecognizer else { return false }
            let startX = converter.localLocation.x - pan.translation(in: pan.view).x
            intent = swipe.intent(startX: startX, velocity: pan.velocity(in: pan.view))
            return intent != nil
        }

        func gestureRecognizer(_ recognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
            guard let scroll = other.view as? UIScrollView else { return false }
            return other === scroll.panGestureRecognizer && scroll.contentSize.width <= scroll.bounds.width + 1
        }
    }
}
