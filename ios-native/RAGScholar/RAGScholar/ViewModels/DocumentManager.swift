//
//  DocumentManager.swift
//  RAGScholar
//
//  Manages document uploads and assignments
//

import Foundation
import Combine
import FirebaseAuth
import UniformTypeIdentifiers
import UIKit

@MainActor
class DocumentManager: ObservableObject {
    static let shared = DocumentManager()

    @Published var documents: [Document] = []
    @Published var isLoading = false
    @Published var isUploading = false
    @Published var uploadProgress: Double = 0.0
    @Published var error: String?
    @Published var searchQuery: String = ""
    @Published var showAllDocuments: Bool = false

    private let apiService = APIService.shared
    private let fileManager = FileManager.default
    private let maxCacheSize: Int64 = 100 * 1024 * 1024 // 100 MB cache limit

    private var documentsDirectory: URL {
        fileManager.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("RAGScholar", isDirectory: true)
            .appendingPathComponent(Auth.auth().currentUser?.uid ?? "signed-out", isDirectory: true)
    }

    private init() {
        createCacheDirectoryIfNeeded()
    }

    // MARK: - Document Fetching

    func fetchDocuments() async {
        isLoading = true
        error = nil

        let owner = Auth.auth().currentUser?.uid
        do {
            let fetched = try await apiService.fetchDocuments()
            guard owner == Auth.auth().currentUser?.uid else { return }
            documents = fetched.sorted { ($0.uploadDate ?? "") > ($1.uploadDate ?? "") }
        } catch {
            guard owner == Auth.auth().currentUser?.uid else { return }
            self.error = error.localizedDescription
        }

        isLoading = false
    }

    // MARK: - Document Upload

    func uploadDocument(data: Data, filename: String, classId: String? = nil, prepared: ReadingSource? = nil) async -> Bool {
        isUploading = true
        uploadProgress = 0.0
        error = nil

        do {
            uploadProgress = 0.3
            HapticManager.shared.impact(.light)
            let document = try await apiService.uploadDocument(
                file: data,
                filename: filename,
                collection: "database", prepared: prepared
            )

            uploadProgress = 1.0

            // Assign to class if classId is provided
            if let classId = classId {
                try await apiService.assignDocumentToClass(
                    documentId: document.id,
                    documentSource: document.filename,
                    classId: classId,
                    operation: "add"
                )

                // Update local document with assigned class
                var updatedDocument = document
                updatedDocument.assignedClasses = [classId]
                documents.insert(updatedDocument, at: 0)
            } else {
                documents.insert(document, at: 0)
            }

            // Cache the uploaded document locally (fire-and-forget)
            _ = try? await cacheDocument(data: data, for: document)

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }

        isUploading = false
        uploadProgress = 0.0
        return self.error == nil
    }

    // MARK: - Document Management

    func assignDocumentToClass(documentId: String, documentSource: String, classId: String) async {


        do {
            try await apiService.assignDocumentToClass(
                documentId: documentId,
                documentSource: documentSource,
                classId: classId,
                operation: "add"
            )

            // Refresh documents to get updated assignments
            await fetchDocuments()

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func removeDocumentFromClass(documentId: String, documentSource: String, classId: String) async {


        do {
            try await apiService.assignDocumentToClass(
                documentId: documentId,
                documentSource: documentSource,
                classId: classId,
                operation: "remove"
            )

            // Refresh documents to get updated assignments
            await fetchDocuments()

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func deleteDocument(_ documentId: String) async {
        do {

            try await apiService.deleteDocument(id: documentId)

            // Remove from local cache
            if let document = documents.first(where: { $0.id == documentId }),
               let cachedURL = getCachedDocumentURL(for: document) {
                try? fileManager.removeItem(at: cachedURL)
            }

            // Remove from local state
            documents.removeAll(where: { $0.id == documentId })

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func updateDocument(_ documentId: String, filename: String) async {
        do {

            let updatedDoc = try await apiService.updateDocument(
                id: documentId,
                filename: filename
            )

            // Update local state
            if let index = documents.firstIndex(where: { $0.id == documentId }) {
                documents[index] = updatedDoc
            }

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func assignToClass(documentId: String, documentSource: String, classId: String) async {
        do {

            try await apiService.assignDocumentToClass(
                documentId: documentId,
                documentSource: documentSource,
                classId: classId,
                operation: "add"
            )

            // Update local state
            if let index = documents.firstIndex(where: { $0.id == documentId }) {
                var assignedClasses = documents[index].assignedClasses ?? []
                if !assignedClasses.contains(classId) {
                    assignedClasses.append(classId)
                    documents[index].assignedClasses = assignedClasses
                }
            }

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    func unassignFromClass(documentId: String, documentSource: String, classId: String) async {
        do {

            try await apiService.assignDocumentToClass(
                documentId: documentId,
                documentSource: documentSource,
                classId: classId,
                operation: "remove"
            )

            // Update local state
            if let index = documents.firstIndex(where: { $0.id == documentId }) {
                var assignedClasses = documents[index].assignedClasses ?? []
                assignedClasses.removeAll(where: { $0 == classId })
                documents[index].assignedClasses = assignedClasses
            }

            HapticManager.shared.success()
        } catch {
            self.error = error.localizedDescription
            HapticManager.shared.error()
        }
    }

    // MARK: - Filtering & Sorting

    func getDocuments(for classId: String?) -> [Document] {
        guard let classId = classId else {
            return documents
        }
        return documents.filter { $0.assignedClasses?.contains(classId) ?? false }
    }

    func searchDocuments(query: String) -> [Document] {
        guard !query.isEmpty else {
            return documents
        }
        return documents.filter { $0.filename.localizedCaseInsensitiveContains(query) }
    }

    // MARK: - Helper Methods

    func formatFileSize(_ bytes: Int?) -> String {
        guard let bytes = bytes else {
            return "Unknown size"
        }

        let formatter = ByteCountFormatter()
        formatter.allowedUnits = [.useKB, .useMB, .useGB]
        formatter.countStyle = .file
        return formatter.string(fromByteCount: Int64(bytes))
    }

    func fileTypeIcon(for fileType: String) -> String {
        switch fileType.lowercased() {
        case "pdf":
            return "doc.fill"
        case "doc", "docx":
            return "doc.text.fill"
        case "txt":
            return "doc.plaintext.fill"
        case "md", "markdown":
            return "doc.richtext.fill"
        default:
            return "doc.fill"
        }
    }

    func validateFileType(_ url: URL) -> Bool {
        let allowedTypes: [UTType] = LocalDevelopment.enabled ? [.pdf, .plainText, .text, .data] : [.pdf, .plainText, UTType(filenameExtension: "md") ?? .plainText]
        let allowedExtensions = ["pdf", "txt", "md", "doc", "docx"]

        if let type = UTType(filenameExtension: url.pathExtension) {
            if allowedTypes.contains(where: { type.conforms(to: $0) }) {
                return true
            }
        }

        return allowedExtensions.contains(url.pathExtension.lowercased())
    }

    // MARK: - Document Caching

    private func createCacheDirectoryIfNeeded() {
        if !fileManager.fileExists(atPath: documentsDirectory.path) {
            try? fileManager.createDirectory(at: documentsDirectory, withIntermediateDirectories: true)
        }
    }

    func getCachedDocumentURL(for document: Document) -> URL? {
        let cachedURL = documentsDirectory.appendingPathComponent("\(document.id).\(document.fileType?.trimmingCharacters(in: CharacterSet(charactersIn: ".")) ?? "pdf")")
        return fileManager.fileExists(atPath: cachedURL.path) ? cachedURL : nil
    }

    func cacheDocument(data: Data, for document: Document) async throws -> URL {
        createCacheDirectoryIfNeeded()
        // Check cache size before adding
        await cleanCacheIfNeeded()

        let cachedURL = documentsDirectory.appendingPathComponent("\(document.id).\(document.fileType?.trimmingCharacters(in: CharacterSet(charactersIn: ".")) ?? "pdf")")
        try data.write(to: cachedURL, options: [.atomic, .completeFileProtection])

        // Update file attributes for cache management
        try fileManager.setAttributes([.modificationDate: Date()], ofItemAtPath: cachedURL.path)

        return cachedURL
    }

    func downloadAndCacheDocument(documentId: String) async throws -> URL {
        guard let uid = Auth.auth().currentUser?.uid else { throw ReadingError.unreadable }
        if !documents.contains(where: { $0.id == documentId }) { await fetchDocuments() }
        guard Auth.auth().currentUser?.uid == uid else { throw ReadingError.unreadable }
        // First check if already cached
        if let document = documents.first(where: { $0.id == documentId }),
           let cachedURL = getCachedDocumentURL(for: document) {
            // Update access time
            try? fileManager.setAttributes([.modificationDate: Date()], ofItemAtPath: cachedURL.path)
            return cachedURL
        }

        if !LocalDevelopment.enabled {
            guard let document = documents.first(where:{ $0.id == documentId }) else { throw ReadingError.unreadable }
            let original = try await StudyWorkspace.original(documentId)
            guard Auth.auth().currentUser?.uid == uid else { throw ReadingError.unreadable }
            return try await cacheDocument(data: original, for: document)
        }
        // Get download URL from backend
        let downloadResponse = try await apiService.getDocumentDownloadURL(id: documentId)

        guard let url = URL(string: downloadResponse.downloadUrl) else {
            throw NSError(
                domain: "DocumentManager",
                code: -1,
                userInfo: [NSLocalizedDescriptionKey: "Invalid download URL"]
            )
        }

        // Download the document
        let data = try await apiService.downloadDocument(from: url)
        guard Auth.auth().currentUser?.uid == uid else { throw ReadingError.unreadable }

        // Cache it
        guard let document = documents.first(where: { $0.id == documentId }) else {
            throw NSError(
                domain: "DocumentManager",
                code: -2,
                userInfo: [NSLocalizedDescriptionKey: "Document not found in local state"]
            )
        }

        return try await cacheDocument(data: data, for: document)
    }

    private func cleanCacheIfNeeded() async {
        do {
            let cacheSize = try getCacheSize()

            if cacheSize > maxCacheSize {
                // Get all cached files sorted by last access time
                let contents = try fileManager.contentsOfDirectory(at: documentsDirectory, includingPropertiesForKeys: [.contentModificationDateKey], options: [.skipsHiddenFiles])

                let sortedFiles = try contents.sorted { file1, file2 in
                    let date1 = try file1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate ?? Date.distantPast
                    let date2 = try file2.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate ?? Date.distantPast
                    return date1 < date2
                }

                // Remove oldest files until under limit
                var currentSize = cacheSize
                for file in sortedFiles {
                    if currentSize <= maxCacheSize / 2 { break } // Clean to 50% of max

                    let attributes = try fileManager.attributesOfItem(atPath: file.path)
                    let fileSize = attributes[.size] as? Int64 ?? 0

                    try fileManager.removeItem(at: file)
                    currentSize -= fileSize
                }
            }
        } catch {
            print("Cache cleanup error: \(error.localizedDescription)")
        }
    }

    private func getCacheSize() throws -> Int64 {
        let contents = try fileManager.contentsOfDirectory(at: documentsDirectory, includingPropertiesForKeys: [.fileSizeKey], options: [.skipsHiddenFiles])

        return try contents.reduce(0) { total, url in
            let attributes = try fileManager.attributesOfItem(atPath: url.path)
            let size = attributes[.size] as? Int64 ?? 0
            return total + size
        }
    }

    func clearCache() async {
        try? fileManager.removeItem(at: documentsDirectory)
        createCacheDirectoryIfNeeded()
    }

    func getCacheSizeFormatted() -> String {
        do {
            let size = try getCacheSize()
            return ByteCountFormatter.string(fromByteCount: size, countStyle: .file)
        } catch {
            return "Unknown"
        }
    }
}
