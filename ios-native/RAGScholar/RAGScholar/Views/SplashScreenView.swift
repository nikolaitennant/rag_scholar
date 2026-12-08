//
//  SplashScreenView.swift
//  RAGScholar
//
//  Loading splash screen
//

import SwiftUI

struct SplashScreenView: View {
    @State private var showContent = false
    @State private var animateDots = false

    var body: some View {
        ZStack {
            Color(uiColor: .systemBackground)
                .ignoresSafeArea()

            VStack(spacing: 24) {
                // Book icon with pulse animation
                Image(systemName: "book.fill")
                    .font(.system(size: 48))
                    .foregroundStyle(.primary)
                    .opacity(showContent ? 1 : 0)
                    .scaleEffect(showContent ? 1 : 0.9)
                    .animation(
                        Animation.easeOut(duration: 0.7)
                            .delay(0.1),
                        value: showContent
                    )

                HStack(spacing: 0) {
                    Text("RAG Scholar")
                        .font(.system(size: 24, weight: .semibold))
                        .foregroundStyle(.primary)

                    // Animated dots
                    HStack(spacing: 2) {
                        ForEach(0..<3) { index in
                            Text(".")
                                .font(.system(size: 24, weight: .semibold))
                                .foregroundStyle(.primary)
                                .opacity(animateDots ? 1 : 0)
                                .animation(
                                    Animation.easeInOut(duration: 0.6)
                                        .repeatForever()
                                        .delay(Double(index) * 0.2),
                                    value: animateDots
                                )
                        }
                    }
                }
                .opacity(showContent ? 1 : 0)
                .offset(y: showContent ? 0 : 8)
                .animation(
                    Animation.easeOut(duration: 0.7)
                        .delay(0.2),
                    value: showContent
                )
            }
        }
        .onAppear {
            showContent = true
            animateDots = true
        }
    }
}

#Preview("Dark Mode") {
    SplashScreenView()
        .preferredColorScheme(.dark)
}

#Preview("Light Mode") {
    SplashScreenView()
        .preferredColorScheme(.light)
}
