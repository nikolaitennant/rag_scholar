# RAG Scholar for iPhone and iPad

From the repository root, run `./ios-native/fetch-reader-model.sh` before opening `ios-native/RAGScholar/RAGScholar.xcodeproj`. The script verifies the SHA-256 of the released Core ML model and vocabulary. Choose the shared **RAGScholar** scheme and an iOS 26 or later simulator. No model key or sign-in is needed to open the included NASA note or ask about a personal document.

The SwiftUI reader uses PDFKit to extract page text, ranks passages, and runs MobileBERT on the device. A matched answer links to the passage and original PDF page. Signed-in readers can save and delete the same three private documents as the web reader. The model and sample ship inside the app.

For the integration tests, start the local services with `./dev/start-local.sh` and press **⌘U** in Xcode. The Debug simulator uses the Firebase emulators on the Mac. The account menu also opens the local workspace for multi-document generative answers and saved chats. Release builds use the configured Firebase project. Set the simulator environment variable `RAG_USE_LIVE=1` to check a release-shaped reader against that project.

The model conversion can be reproduced with `ios-native/prepare_reader.py` using Python 3.11, coremltools 8.3, PyTorch 2.5.1, transformers 4.46.3 and NumPy 1.26. The script verifies the upstream checkpoint and produces full-precision weights. The native tests check its output on a new passage as well as the sample.

The app has not been submitted to the App Store. A signed TestFlight build requires an Apple Developer team, a distribution identity and App Store Connect configuration.
