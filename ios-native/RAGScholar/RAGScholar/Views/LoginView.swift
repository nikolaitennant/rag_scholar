import SwiftUI

struct LoginView: View {
    var openReader: (() -> Void)? = nil
    @EnvironmentObject private var authManager: AuthenticationManager
    @Environment(\.colorScheme) private var scheme
    @State private var isSignUp = false
    @State private var showPassword = false
    @State private var isForgotPassword = false
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var errorMessage: String?
    @State private var successMessage: String?
    @FocusState private var focusedField: Field?

    private enum Field { case name, email, password }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if let theme = StudyTheme.catalogue.first {
                    ThemeArtwork(theme: theme, ratio: 3.1).clipShape(.rect(cornerRadius: 18))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text(isForgotPassword ? "Reset password" : isSignUp ? "Create an account" : "Welcome back")
                        .font(.system(.largeTitle, design: .serif).weight(.medium))
                        .accessibilityAddTraits(.isHeader)
                    Text(isForgotPassword ? "We’ll email you a reset link." : isSignUp
                        ? "Bring your class readings and ask your first question." : "Sign in to your classes, documents and chats.")
                        .foregroundStyle(.secondary)
                }
                VStack(alignment: .leading, spacing: 14) {
                    if isSignUp && !isForgotPassword {
                        field("Full name") {
                            TextField("Enter your full name", text: $name)
                                .textContentType(.name).focused($focusedField, equals: .name)
                                .submitLabel(.next).onSubmit { focusedField = .email }
                        }
                    }
                    field("Email") {
                        TextField("Enter your email", text: $email)
                            .keyboardType(.emailAddress).textContentType(.emailAddress)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .focused($focusedField, equals: .email)
                            .submitLabel(isForgotPassword ? .go : .next)
                            .onSubmit { if isForgotPassword { handleSubmit() } else { focusedField = .password } }
                    }
                    if !isForgotPassword {
                        field("Password") {
                            HStack(spacing: 8) {
                                Group {
                                    if showPassword { TextField("Enter your password", text: $password) }
                                    else { SecureField("Enter your password", text: $password) }
                                }
                                .textInputAutocapitalization(.never).autocorrectionDisabled()
                                .textContentType(isSignUp ? .newPassword : .password)
                                .focused($focusedField, equals: .password)
                                .submitLabel(.go).onSubmit { handleSubmit() }
                                Button {
                                    showPassword.toggle()
                                } label: {
                                    Image(systemName: showPassword ? "eye.slash" : "eye").frame(minWidth: 44, minHeight: 44)
                                }
                                .foregroundStyle(.secondary)
                                .accessibilityLabel(showPassword ? "Hide password" : "Show password")
                            }
                        }
                    }
                }
                if let errorMessage { Text(errorMessage).foregroundStyle(.red).font(.callout) }
                if let successMessage { Text(successMessage).foregroundStyle(.primary).font(.callout) }
                Button(action: handleSubmit) {
                    HStack {
                        if authManager.isLoading { ProgressView() }
                        Text(isForgotPassword ? "Send reset email" : isSignUp ? "Create Account" : "Sign In")
                    }
                    .frame(maxWidth: .infinity, minHeight: 32)
                }
                .buttonStyle(.glassProminent).controlSize(.large)
                .disabled(authManager.isLoading)
                VStack(spacing: 0) {
                    if !isSignUp && !isForgotPassword {
                        Button("Forgot your password?") {
                            isForgotPassword = true
                            errorMessage = nil
                            successMessage = nil
                            focusedField = .email
                        }.frame(minHeight: 44)
                    }
                    Button(isForgotPassword ? "Back to sign in" : isSignUp ? "Already have an account? Sign in" : "Need an account? Sign up") {
                        focusedField = nil
                        if isForgotPassword { isForgotPassword = false }
                        else { isSignUp.toggle(); password = "" }
                        errorMessage = nil
                        successMessage = nil
                    }.frame(minHeight: 44)
                    if let openReader {
                        Button("Try the document reader", action: openReader).frame(minHeight: 44)
                    }
                }
                .font(.subheadline).frame(maxWidth: .infinity)
            }
            .frame(maxWidth: 440, alignment: .leading)
            .padding(.horizontal, 24).padding(.vertical, 20).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(StudyTheme.catalogue.first?.paper(scheme) ?? Color(.systemBackground))
        .tint(StudyTheme.catalogue.first?.accent(scheme) ?? .accentColor)
    }

    private func field(_ title: LocalizedStringKey, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.subheadline.weight(.semibold)).accessibilityHidden(true)
            content()
                .padding(.horizontal, 12).padding(.vertical, 3)
                .frame(minHeight: 48)
                .background(.background, in: .rect(cornerRadius: 12))
                .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.secondary.opacity(0.28)).allowsHitTesting(false) }
        }
    }

    private func handleSubmit() {
        guard !authManager.isLoading else { return }
        focusedField = nil
        errorMessage = nil
        successMessage = nil

        // Validation
        if email.isEmpty {
            errorMessage = "Please enter your email"
            return
        }

        if !isForgotPassword && password.isEmpty {
            errorMessage = "Please enter your password"
            return
        }

        if isSignUp && name.isEmpty {
            errorMessage = "Please enter your name"
            return
        }

        Task {
            do {
                if isForgotPassword {
                    // Reset password
                    try await authManager.resetPassword(email: email)
                    successMessage = "Password reset email sent! Check your inbox."
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
                        isForgotPassword = false
                        successMessage = nil
                    }
                } else if isSignUp {
                    // Sign up
                    try await authManager.signUp(email: email, password: password, displayName: name)
                } else {
                    // Sign in
                    try await authManager.signIn(email: email, password: password)
                }
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}

#Preview {
    LoginView()
        .environmentObject(AuthenticationManager.shared)
}
