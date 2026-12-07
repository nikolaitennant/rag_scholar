import SwiftUI

struct ClassDetailsForm: View {
    let editing: UserClass?
    let onSave: (UserClass) -> Void
    @EnvironmentObject private var classes: ClassManager
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var kind: String
    @State private var subject: DomainType
    @State private var busy = false
    @State private var problem: String?
    @State private var confirmingDelete = false
    @FocusState private var naming: Bool

    init(editing: UserClass? = nil, onSave: @escaping (UserClass) -> Void = { _ in }) {
        self.editing = editing
        self.onSave = onSave
        _name = State(initialValue: editing?.name ?? "")
        _kind = State(initialValue: editing?.kind ?? "class")
        _subject = State(initialValue: editing?.domainType ?? .general)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if editing == nil {
                        Picker("Type", selection: $kind) {
                            Text("Class").tag("class")
                            Text("Project").tag("project")
                        }.pickerStyle(.segmented)
                    }
                    TextField(kind == "project" ? "Project name" : "Class name", text: $name)
                        .focused($naming).submitLabel(.done)
                        .onSubmit { if canSave { save() } }
                    Picker("Subject", selection: $subject) {
                        ForEach(DomainType.allCases, id: \.self) { Text($0.displayName).tag($0) }
                    }
                }
                if editing != nil {
                    Button("Delete " + kind, role: .destructive) { confirmingDelete = true }
                }
                if let problem { Text(problem).font(.footnote).foregroundStyle(.secondary) }
            }
            .navigationTitle(editing == nil ? "New " + kind : "Edit " + kind)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(busy) }
                ToolbarItem(placement: .confirmationAction) {
                    if busy { ProgressView() }
                    else { Button(editing == nil ? "Create" : "Save", action: save).disabled(!canSave) }
                }
            }
            .confirmationDialog("Delete \(editing?.name ?? kind)?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                Button("Delete " + kind, role: .destructive) {
                    guard let editing else { return }
                    busy = true
                    Task {
                        await classes.deleteClass(editing.id)
                        busy = false
                        if let error = classes.error { problem = error } else { dismiss() }
                    }
                }
            }
            .onAppear { if editing == nil { naming = true } }
        }.interactiveDismissDisabled(busy)
    }

    private var canSave: Bool { !busy && !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private func save() {
        guard canSave else { return }
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        busy = true
        naming = false
        Task {
            let saved: UserClass?
            if let editing {
                await classes.updateClass(editing.id, name: title, domainType: subject, description: editing.description)
                saved = classes.classes.first { $0.id == editing.id }
            } else {
                saved = await classes.createClass(name: title, domainType: subject, description: nil, kind: kind)
            }
            busy = false
            if let error = classes.error { problem = error }
            else if let saved { onSave(saved); dismiss() }
        }
    }
}
