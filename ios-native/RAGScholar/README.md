# RAG Scholar for iPhone and iPad

The iPhone and iPad app is in private beta through TestFlight. The simulator and release builds use the same private classes, files and conversations as the [web workspace](https://ragscholar.nikolaitennant.com/).

To run it from source, open `ios-native/RAGScholar/RAGScholar.xcodeproj`, choose the shared **RAGScholar** scheme and run it on an iOS 26 or later simulator.

Study questions use the hosted OpenAI service. Readers choose whether to send reading text for semantic indexing and share their question, recent turns and relevant passages for answers. The iPhone and browser reuse the same private indexes. Cited answers open the original readings, and PDFKit opens the cited page. The provider key stays in the answer service.

For integration tests, start the Firebase emulators and run **⌘U**. Tests use the isolated demo project. To use the optional Python development stack in a manual simulator session, set `RAG_USE_EMULATORS=1` in the launch scheme.

## Try it privately

The Simulator runs on your Mac with Xcode. To install the app on your own iPhone or iPad, sign in under **Xcode → Settings → Accounts**, connect the device, and enable Developer Mode on the device if prompted. In the RAGScholar target, open **Signing & Capabilities**, enable automatic signing and select your Personal Team. Choose your device as the run destination and press **⌘R**. With a free Apple Account the provisioning profile lasts seven days. Run it from Xcode again to renew. Students can also sign in to the web workspace from Safari. [Apple’s guide to personal device testing](https://developer.apple.com/help/account/basics/about-your-developer-account)

## Invite students through TestFlight

1. Select a team with an active Apple Developer Program membership in Xcode. The distribution bundle ID for this project is `com.ragscholar.RAGScholar`. Register it with that team and create an iOS app record using the same ID under **App Store Connect → Apps → + → New App**. [Create an app record](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/)
2. Choose a generic iOS device as the build destination and select **Product → Archive**. In **Window → Organizer → Archives**, choose the archive and select **Distribute App → App Store Connect → Upload**. Use a new build number for each subsequent upload of that version. [Upload builds](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)
3. When processing finishes, open the app’s **TestFlight** tab. For a student pilot, create an external testing group, enter the beta description and feedback address, and add the build for Beta App Review. Once approved, invite students by email. They install the build in Apple’s TestFlight app. A public App Store release is a separate decision. [Invite external testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers/)
