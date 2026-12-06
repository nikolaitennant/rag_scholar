# RAG Scholar for iPhone and iPad

Open `ios-native/RAGScholar/RAGScholar.xcodeproj`, choose the shared **RAGScholar** scheme and run it on an iOS 26 or later simulator. The default simulator and Release builds connect to the same private Firebase account, classes, files and conversations as the [web workspace](https://ragscholar.nikolaitennant.com/).

Study questions use the hosted OpenAI service. On the first question, the reader chooses whether to share their question, recent turns and relevant passages. Cited answers link to the original readings. PDFKit opens a cited PDF page. The shared provider key lives in the answer service.

For integration tests, start the Firebase emulators and run **⌘U**. Tests use the isolated demo project. To use the optional Python development stack in a manual simulator session, set `RAG_USE_EMULATORS=1` in the launch scheme.

A signed TestFlight build requires an active Apple Developer team and App Store Connect access.
