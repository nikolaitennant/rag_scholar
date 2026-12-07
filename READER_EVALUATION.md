# Checking RAG Scholar’s answers

## Chapter imports, semester history and answers across readings, 7 December 2026

A student imported pages 29–33 of the 42-page MIT economics pack on the public service. Asked about exports and imports on page 31, the service returned three passages from page 31. The shared generation allowance had been reached. Repeating the same request and signing in again recovered the saved result. A separate mobile WebKit test opened selected pages of the original PDF on the released website. The iPhone simulator preserved the page numbering and original bytes for a 42-page PDF containing a mix of text and scans. In a second production check, the service identified the image-only page in a two-page handout and directed the student to the original before reserving model usage.

### What the model answered

We wrote two fictional courses with six readings each. They include an early count, a correction, a competing denominator and a forecast. We froze the [questions, required facts and expected source pages](dev/fixtures/class-evidence.json) before the first OpenAI call. A private evaluation used the production retrieval, answer and evidence-review code with an explicit model-spend ceiling. We checked the material claims against the source text and graded the completed answer separately from the first eight retrieved passages. The [recorded answers, quotes, initial pages, timings and costs](dev/fixtures/class-evidence-results.json) can be checked without calling a model.

| Question set | All required pages in initial results | Final answers with correct claims and supporting pages | Correctly declined for missing evidence |
| --- | --- | --- | --- |
| Museum visitor survey, development | 3/3 | 3/3 | 1/1 |
| Water sampling, held out | 4/4 | 4/4 | 2/2 |

For example, the North Inlet readings reported 54 positive filter readings, including four repeats, across 125 distinct samples. The model reconciled the readings to 50 positive samples and a 40% detection rate. It declined to infer the concentration in the water. Every quotation in the seven substantive answers matched the cited source page. Median response time across the ten questions was 6.8 seconds. Model and embedding charges totalled US$0.061211. Both classes use short readings, so this sample leaves performance on longer, noisier courses open.

In a separate [four-pair follow-up test](dev/fixtures/open-citation-cases.json), the student asked which denominator the open source used and why. With just the same chat history, the model asked which of the two sources was open in all four trials. With the open citation supplied, it identified the right number, unit and rationale in all four, including both previously unseen notebook cases. The eight calls used US$0.027277. Together, the two sets cost US$0.088488. We rendered the underlying test readings as PDFs and reopened all 36 recorded citations across 17 source pages. Chromium, WebKit and native PDFKit each located the recorded quote on its cited page.

A separate keyword-ranking experiment increased the weight on distinctive title terms. Full annotated-evidence coverage improved from 60 to 63 out of 132 questions on the first 48 QASPER papers, then fell from 90 to 88 out of 153 on the next 60 papers. We kept the existing ranking for the release. The evaluator accepts `--offset` to repeat those disjoint tests.

### What survived a disconnect

A simulated student saved 62 turns containing 593,340 bytes of answers, signed back in and reopened an early citation on page 2. When the save acknowledgement was dropped, the retry recovered the completed turn with one simulated generation. Two simultaneous sends to the same conversation admitted one writer. Deleting the synthetic account’s history removed its turn records. The browser also opened the first citation in a 46-turn conversation. The native client signed back into a 42-turn conversation, paged back and reopened a citation saved in the previous format. On each client, the student asked a new question in that same thread and signed in again to recover the answer. These persistence tests used a simulated model reply.

Run the stored-answer checks without an API key:

```sh
node dev/evaluate-class-evidence.mjs dev/fixtures/class-evidence-results.json
node dev/test-turn-history.mjs  # requires the local Firebase emulators
```

To repeat the paid evaluation, set a development `OPENAI_API_KEY` and run these commands with Node 24. The shared SQLite ledger reserves up to US$0.24 for the complete run.

```sh
evaluation_dir="$(mktemp -d)"
node dev/evaluate-course-pilot.mjs "$evaluation_dir" development --class-evidence
node dev/evaluate-course-pilot.mjs "$evaluation_dir" holdout --class-evidence
```

## A class using the reader at once, 7 December 2026

We registered 41 synthetic students in the local Firebase Auth and Firestore emulators, in batches of 1, 4, 12 and 24. Each uploaded two private readings, retrieved a unique calibration reference, saved a conversation, signed back in, and recovered the same history and original file bytes. All 41 completed the journey in each of two runs. At 24 simultaneous students, the 95th percentile for that workflow was 182 ms and 315 ms across the two runs. The figures cover the local database and retrieval path. Internet latency, model latency and hosting throughput require separate measurements.

Three concurrent mobile WebKit sessions also completed the account and storage workflow on the public site. Each student registered, created a class, uploaded a text file with a unique reference, then signed in from a fresh browser session and recovered the class and the exact text from the original file. All three finished in 11 seconds in total, including deletion of their test accounts and data.

A second test sent 24 simultaneous reading questions through the production research, evidence-review and quota code with a simulated provider. Under a fresh standard pilot allowance, the earlier scheduler finished 11 checked fixture answers and returned passages to 13 readers. Reserving an evidence-check call when research begins raised that to 17 checked answers and seven passage results within the same daily ceiling of 35 provider calls. The seven students kept their personal answer allowance. Question complexity, shared usage and the cash limit affect results on the live service.

For page selection we asked for each of the 25 pages across four MIT lecture PDFs by filename and page number. The requested page ranked first for 3 of 25 prompts before the change and 25 of 25 afterwards. A separate six-case check put a short answer late in a passage. The first excerpt contained the answer in zero cases before the change and all six afterwards. Every displayed excerpt matched the original text exactly. These measures describe evidence retrieval and display. The separately graded model-answer benchmark follows below.

Run the local checks with the Firebase emulators and the extracted course PDFs.

```sh
node dev/test-study-capacity.mjs
npm --prefix services/study-answers test
node dev/evaluate-page-lookup.mjs /tmp/rag-course-pilot/course-pages.json
```

## Two MIT courses with simulated students, 7 December 2026

We tested four original lecture PDFs from MIT OpenCourseWare. We wrote 12 questions for each course, checked the answers against the original pages, and froze the marking guide before the first model call. Six questions from each course formed the development set. The other six stayed out of tuning. All questions and grades in this study came from the evaluator. No students participated. [Probability and statistics readings](https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2022/resources/readings/) · [Microeconomics lecture notes](https://ocw.mit.edu/courses/14-01-principles-of-microeconomics-fall-2023/resources/lecture-notes/) · [Frozen questions, answers, pages and source hashes](https://github.com/nikolaitennant/rag_scholar/blob/7bc0bfb/dev/fixtures/mit-course-pilot.json)

The published reader extracted 25 pages across the four PDFs. A private developer session ran the same OpenAI embeddings, retrieval tools, answer model and evidence review as the public service. Each question started a fresh chat and had access only to its course readings. The model received the question and retrieved reading material. The reference answers and marking guide stayed outside its input.

| Measure | Development | Held out |
| --- | ---: | ---: |
| Answerable questions with the correct requested result | 10/10 | 10/10 |
| Answerable questions with accurate terminology throughout the explanation | 9/10 | 10/10 |
| Answerable questions for which the cited pages support every requested result | 10/10 | 10/10 |
| Missing facts appropriately declined | 2/2 | 2/2 |
| Quoted excerpts found verbatim on their cited page, after normalising whitespace | 21/21 | 23/23 |
| First retrieval included all pages named in the marking guide, before tool calls | 10/10 | 9/10 |

The tutor correctly read 45 true positives out of 543 positive tests from a screening table. In the held-out basketball example it distinguished four successful free throws from five attempts including the first miss. It declined to invent an observed sample size. On the two-reading question about cards and dice, the first search missed the expected-value example in the guide. The answer found another valid proof using the distribution of the two-dice sum. Both readings were cited.

Two details would be easy to miss in a pass/fail score. In development the tutor got the expected number of tails right but called the calculation a *geometric mean*. The revised tutor used *expected value* on a separate rerun, which is excluded from the table. In the held-out run one PDF citation selected only a denominator and the result of a stacked fraction. The complete original page supports the arithmetic. The isolated excerpt is hard to interpret. Students can open the original layout to read equations and tables.

The 24 scored questions used 50 generation and review calls and 33 embedding requests. The application’s usage calculation was US$0.237, or just under one cent per question. Median answer time in the private session was 6.2 seconds. Two additional development rechecks brought the measured model usage to US$0.266. These are model charges for this evaluation. They exclude the public interface checks and hosting.

### Three student journeys

| Scenario | What we verified |
| --- | --- |
| First-time probability student on a phone-sized browser | Registered, created a class, uploaded two original PDFs and asked about the screening table. The public chat generated an answer. Its citation opened the highlighted row on PDF page 10. |
| Economics student switching devices | A desktop chat generated a two-reading answer and both source links opened their original pages. A separate cross-device replay used the recorded OpenAI answer and the temporary account’s actual document IDs. Mobile WebKit and a relaunched native iPhone simulator both reopened the saved Firestore conversation. The simulator opened its cited economics reading. |
| Student with a full course pack in mobile WebKit | The 42-page lecture pack exceeded the 24-page upload limit. Adding the individual lecture worked and the student could ask and check a source. The old error stayed on screen and overlapped an achievement notification. The published fix puts the alert beside the upload control, identifies the page count, and clears the alert on retry. Repeating the sequence on the released site preserved both saved readings. |

A repeat of the public desktop question reached the shared generation allowance. The app returned related passages with working links. That response is recorded as retrieval only and is excluded from the accuracy results. The public limits did not change. We removed the temporary accounts and their documents and conversations. These automated journeys verify concrete tasks and persistence. They do not measure whether students would discover the controls unaided or learn more from the answers.

### Reproducing the course test

With the reader running on localhost:3000, the first command downloads the four original PDFs and the oversized pack, verifies their hashes, and extracts text through the browser. For the two model runs, set a development `OPENAI_API_KEY` in the environment and use Node 24. The local SQLite ledger keeps both phases within a combined US$0.70 reservation cap for the same evaluation directory. Each case can be run once in that directory.

```sh
node frontend/scripts/extract-course-readings.cjs /tmp/rag-course-pilot
node dev/evaluate-course-pilot.mjs /tmp/rag-course-pilot development
node dev/evaluate-course-pilot.mjs /tmp/rag-course-pilot holdout
```

## Following an answer into two published papers, 7 December 2026

We uploaded the original papers by Vu and colleagues and Martin and colleagues to one temporary class. Both study sentence simplification and describe the same benchmark. Before asking the live app, we recorded the expected answers and source pages. We then asked three questions in a single conversation on a phone-sized web browser. [Vu et al.](https://aclanthology.org/N18-2013/) · [Martin et al.](https://aclanthology.org/2020.lrec-1.577/)

| Student question | Expected evidence | What happened |
| --- | --- | --- |
| How did Vu’s volunteers judge simplifications? | Fluency, adequacy and simplicity, each on a five-point scale. Vu, PDF page 4. | All three dimensions and the scale were correct. The answer also appended a general caveat without identifying an uncertain detail. |
| My notes say both studies used 359 sentences for human ratings. What did each number count? | Vu selected 40 sentences per test set for human ratings. Martin’s WikiLarge test split contained 359 examples. Vu, page 4 and Martin, page 3. | The answer corrected the premise and cited the appropriate page in each paper. |
| What was the median time the volunteers took per sentence? | Vu did not report a median rating time. | The answer said the readings contained insufficient evidence and supplied no number. |

All six citation links opened the expected page with the quoted words highlighted. The first question indexed 108 passages with OpenAI embeddings. Both follow-ups reused those vectors. These three cases check attribution, follow-up context and an unsupported question. General coursework accuracy still needs a broader sample.

The subsequent two-course pilot is reported at the top of this page.

## Five questions in a six-reading class, 7 December 2026

Three fictional students used separate chats in one temporary production account. Through the mobile web interface, we created a class and uploaded six PDFs totalling 20 pages. Two field reports contained observations. Other readings discussed forecasts, time aboard a tram and how platform waits were measured. We wrote the questions, expected answers and required pages before asking the live OpenAI service. [Readings and marking guide](dev/fixtures/transit-seminar.json)

| Student task | What the live app returned |
| --- | --- |
| Maya asked for the observed median wait at Moorfield. | 15 minutes before the change and 9 minutes in the final week. The source button opened page 3 of the Moorfield field report. |
| Maya followed up with “that one” and asked for the difference from Calder Quay. | Moorfield saved 6 minutes and Calder Quay saved 2. The answer showed the subtraction and linked page 3 of both field reports. |
| Eli opened a new chat and compared the trials without naming either site or paper. | Moorfield saved 4 minutes more. Both field reports were cited on the correct pages. |
| Sam asked about a purported four-minute final wait. | Four minutes was the forecast. The final observed median was 10 minutes. The answer linked the forecast on page 2 and the observation on page 3 of their respective readings. |
| Sam asked how many wheelchair users participated. | The app said there was insufficient evidence and supplied no count or citation. |

All five responses matched the marking guide on meaning. All ten citations opened the source viewer with a link to the expected page of the original PDF. Five quoted passages contained a spacing error in the extracted word “final”. We traced it to the browser inserting a space between two PDF text runs. After fixing extraction, we reopened all six PDFs and compared the text of each of the 20 pages to the originals. The five model answers above are from the first run. The initial question indexed 20 passages with OpenAI, and the four subsequent questions reused all 20 embeddings.

To repeat the page comparison without calling a model, run `node frontend/scripts/evaluate-study-class.cjs --check-pdfs`. To run the five student questions, use `--live`. The latter uses one account’s daily question allowance and deletes the temporary account and its class files afterwards. The results above describe a controlled seminar with short, legible readings. They do not establish performance on arbitrary coursework.

### Searching across a whole class

The earlier ranking kept three strong passages, then allocated a slot to each reading in upload order. Relevant passages in the same paper could be displaced. The revised search takes the eight most relevant passages across the class. When a question names papers, it still searches those papers individually. The model can request another search or open an original page.

We compared the two rankings on 736 questions from 276 QASPER papers, grouped six to a class. We used this separate split after choosing the change on the 410-paper split. Each row counts questions with evidence in the first eight passages, before the model reads or calls tools. [QASPER dataset and evaluation paper](https://aclanthology.org/2021.naacl-main.365/)

| Evidence retrieved in a class-wide search | Before | After |
| --- | ---: | ---: |
| Keywords, at least one annotated passage | 337/736 (45.8%) | 448/736 (60.9%) |
| Keywords, one annotator’s complete evidence set | 282/736 (38.3%) | 398/736 (54.1%) |
| Keywords and MiniLM, at least one annotated passage | 388/736 (52.7%) | 489/736 (66.4%) |
| Keywords and MiniLM, one annotator’s complete evidence set | 315/736 (42.8%) | 427/736 (58.0%) |

The 736-question hybrid comparison used MiniLM locally. The live student exercise used OpenAI embeddings. Even with the improved ranking, the first eight passages missed every annotated passage for 247 of the 736 MiniLM questions. Final answer accuracy on that split remains unmeasured.

## OpenAI hybrid retrieval, 6 December 2026

We indexed the first six eligible papers in sorted QASPER test-set order in a private account on the live service. They produced 248 passage embeddings. Reading the first paper’s index a second time reused all 68 vectors. We scored every question in that six-paper group with an answerable annotation and locatable text evidence, using the same source-overlap rule as the larger keyword evaluation below.

| Human evidence in the first eight passages | Keywords | Keywords + OpenAI | Keywords + MiniLM |
| --- | ---: | ---: | ---: |
| At least one evidence passage, searching the specified paper | 12/15 | 15/15 | 14/15 |
| Complete annotated evidence set, searching the specified paper | 9/15 | 12/15 | 11/15 |
| At least one evidence passage, searching all six papers | 7/15 | 9/15 | 12/15 |
| Complete annotated evidence set, searching all six papers | 5/15 | 7/15 | 7/15 |

All three conditions used the same questions, papers and page windows. The OpenAI vectors came from the deployed indexing service. The alternative used the repository’s 384-dimensional MiniLM encoder on a local CPU. Both used the production ranker and signed-byte compression for passage and question vectors. An interactive question uses its full-precision query vector. These counts measure initial retrieval on fifteen questions. Generation, tool calls and citation verification are evaluated separately. [QASPER paper and annotations](https://aclanthology.org/2021.naacl-main.365/) · [MiniLM model card](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2)

We also compared keyword search with the same keyword search plus MiniLM across 1,082 questions from 410 papers. With the intended paper open, adding the free encoder raised the number of questions with an annotated passage in the first eight from 899 to 967 (83.1% to 89.4%). When searching a six-paper class without naming the paper, it raised that count from 528 to 601 (48.8% to 55.5%). In that harder setting, the retrieved passages contained one annotator’s entire evidence set for 495 questions (45.7%). We evaluated OpenAI on the six-paper sample above. We have yet to compare both encoders across the full set.

We repeated the comparison on the separate 736-question split with the same settings. Adding MiniLM raised the single-paper count from 593 to 638 (80.6% to 86.7%) and the class-wide count from 337 to 388 (45.8% to 52.7%). Naming the paper in the class-wide question raised MiniLM’s count to 585 (79.5%).

We also checked the live mobile web client after the pilot reached its daily answer allowance. A reader uploaded a 14-page field log and asked why the climbers halted their expedition. The first search result opened the correct passage on page 14, which said the oxygen cylinders were empty. The interface identified this as a passage search. The reader could still open the original PDF.

To reproduce the offline comparison from the repository root, install `python -m pip install -e '.[hosted]'` in a virtual environment and download the pinned CPU encoder with `python dev/bundle-encoder.py .cache/rag-scholar/minilm`. Run `PYTHON=python node services/study-answers/evaluate-retrieval.js --minilm /path/to/qasper-test-v0.3.json`. Add `--papers 6` to reproduce the smaller group or omit `--minilm` for keyword search alone.

## Hosted OpenAI study agent, 6 December 2026

The production web and iOS apps call the same server-side GPT-6.2 Sol agent. A live test created two private classes, added two survey readings to the first and a sponsor name to the second. The agent calculated the 15-pair difference from the counts of 37 and 52, linked both source passages and declined to name a sponsor for the first class. A separate cross-device test opened a web-created class on iPhone and carried a cited follow-up back to the browser.

We also sent five full papers from the QASPER test set through private class libraries. On the three answerable questions, the responses identified the authors’ explanation for urban word-use patterns, the Craigslist Bargaining dataset and the 5,415-sentence political-debate dataset. Each reply included a quotation from a human-annotated evidence paragraph. All displayed quotations appeared in their source papers.

The first run exposed two problems on the unanswerable questions. The model inferred relative model size from a description of the architecture, and a refusal included an uncited score. The service now checks whether the evidence establishes the property actually asked about and suppresses factual commentary from refusals. It declined both questions on replay. These five examples were used during development. They do not supply an overall accuracy estimate. [QASPER dataset and methodology](https://aclanthology.org/2021.naacl-main.365/)

After that change, two additional questions were held back for a final check. The agent named LightGBM with evidence from the paper and correctly declined to say whether another method could eliminate racial or ethnic biases. This is a two-question spot check.

We also uploaded the original 11-page NeurIPS version of *Attention Is All You Need* through the live mobile web interface. Using Table 2, the reader returned 27.3 and 28.4 BLEU for English–German and calculated a difference of 1.1. A follow-up asked about French without repeating the paper or model names. The reader returned 38.1 and 41.0, a difference of 2.9. Both answers cited page 8 of this PDF. It declined a third question asking for the exact training seed, which the paper does not specify. This exercises PDF extraction, table columns, conversation history and abstention in one class. [Original NeurIPS paper](https://proceedings.neurips.cc/paper_files/paper/2017/file/3f5ee243547dee91fbd053c1c4a845aa-Paper.pdf)

## Does the first search find the right passage in a class?

We grouped papers into classes of six and gave each file its published title. The same question was asked with one paper open, across the class, and across the class with the intended paper named. In the first version, mentioning a title rewarded every passage in that file for matching the same words. The revised service recognises an explicit title and searches that paper for the subject of the question. If two readings are named, both can contribute passages.

The QASPER test split supplied 1,082 eligible questions across 410 papers for development. Naming the paper raised the fraction of questions with some annotated evidence in the initial search from 51.2% to 79.4%. We then ran the same code on QASPER’s separate development split, held aside for this comparison. It supplied 736 eligible questions across 276 papers. [QASPER dataset](https://huggingface.co/datasets/allenai/qasper)

| How the 736 held-back questions were asked | Questions with any annotated passage | Questions covering one annotator’s whole evidence set | Retrieved passages overlapping annotated evidence |
| --- | ---: | ---: | ---: |
| One reading open | 80.6% | 71.5% | 18.7% |
| Six readings, original question | 45.8% | 38.3% | 7.2% |
| Six readings, named paper, previous search | 46.2% | 38.2% | 7.0% |
| Six readings, named paper, revised search | 76.2% | 65.9% | 15.7% |

These figures measure passages available before the model uses its tools. The last column counts overlap with the annotated evidence, which can omit other useful passages. Each scored question had text evidence and no annotator marking it unanswerable. A passage had to overlap at least 100 consecutive characters of an annotated paragraph, or the whole paragraph if shorter. Scanned pages, table images, conversational follow-ups and final answer accuracy need separate evaluation.

The distinction matters for comparisons. A search can find evidence for one part while missing the other part that determines the answer. A 2026 multi-document study found this failure across several models and measured whether both the answer and its citations were correct. [Banerjee et al., Findings of EMNLP 2026](https://aclanthology.org/2026.findings-emnlp.2222/)

To reproduce, run `node services/study-answers/evaluate-retrieval.js /path/to/qasper-dev-v0.3.json`. The same command accepts `qasper-test-v0.3.json`. It reads public data from disk and makes zero model calls. For the previous result, run the same evaluator against `library.js` from commit `9225958`. [Validation data](https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-train-dev-v0.3.tgz) · [Test data](https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz)

## Historical browser reader

The following results describe the earlier on-device implementation at commit `ca59479`. They measure retrieval and answer selection separately.

The comparison used 48 questions from 45 papers in the QASPER v0.3 test set. The same question IDs and full paper text went into both revisions. A stable hash selected 32 single-span questions with a human-annotated evidence paragraph and 16 questions all annotators marked unanswerable. Papers had to fit the app’s text limit. Each paragraph was passed as one source unit so the retrieved location could be compared with the human evidence. These location scores do not measure PDF page extraction. [QASPER paper](https://aclanthology.org/2021.naacl-main.365/)

| On this sample | Keyword retrieval at 07f1dcf | Hybrid retrieval and revised span selection |
| --- | ---: | ---: |
| Human evidence in the first four retrieved paragraphs | 12/32 | 19/32 |
| Final answer drawn from a human evidence paragraph | 6/32 | 11/32 |
| Exact answer after normalisation | 2/32 | 3/32 |
| Mean answer-token F1 on answerable questions | 0.139 | 0.186 |
| Unanswerable questions correctly declined | 10/16 | 10/16 |

The new reader returned 27 answers across the 48 questions. Six were responses to questions marked unanswerable. An exact quote is evidence that those words appear in the paper. Whether the quote answers the question requires a separate check. This small sample excludes yes/no, abstractive, multi-span, table and figure questions. It cannot establish the system’s accuracy on a course, a subject area or student traffic generally.

On the original Transformer paper, the earlier reader returned “5.2” for a hardware question. The revised reader found “NVIDIA P100 GPUs” and followed a question about the base model’s training time with the big model’s 300,000 steps (3.5 days). These are individual regression checks. [Attention Is All You Need](https://proceedings.neurips.cc/paper/7181-attention-is-all-you-need.pdf)

## Independent paper holdout, December 2026

The revised reader uses all available windows for small texts and preserves candidates from distinct documents in longer collections. It adds [deepset’s TinyRoBERTa](https://huggingface.co/deepset/tinyroberta-squad2) for reading long selections. On the original diagnostic questions, exact answers rose from 3 to 6 out of 32 and correct abstentions from 10 to 11 out of 16. Selection of the annotated paragraph fell from 11 to 9 out of 32 on that same set.

Before inspecting the next set, we froze the worker and selected a new sample by paper. These 48 papers have no overlap with the diagnostic sample. Both workers received identical questions and paper text.

| Independent QASPER questions | Previous reader | Revised reader |
| --- | ---: | ---: |
| Human evidence in first four paragraphs | 20/32 | 20/32 |
| Final answer drawn from a human evidence paragraph | 6/32 | 7/32 |
| Exact answer with human evidence | 1/32 | 3/32 |
| Mean answer-token F1 | 0.082 | 0.139 |
| Unanswerable questions correctly declined | 13/16 | 15/16 |

The independent run still missed most exact answers. Treat answers as a starting point for reading the original. These figures apply to the extractive browser reader. The cloud explanation model uses a separate answerer. Its smaller check is below. Evidence coverage across documents matters particularly for comparisons, as shown by [Banerjee et al.](https://aclanthology.org/2026.findings-emnlp.2222/). [RESEARCHQA](https://aclanthology.org/2026.tacl-1.62/) also studies question answering and evidence in research literature.

## Five questions through the initial cloud explanation model

Before adding a separate evidence review, we took the first three answerable and first two unanswerable questions from that fixed independent sample, in their existing order. The published browser worker selected the passages from each full paper. A single signed-in test account sent those passages to the public cloud service, within its normal five-question allowance. We compared the returned claims with the annotators’ answers and evidence.

| Question | What the reader saw |
| --- | --- |
| Explanation for urban scaling | It quoted a related discussion and missed the authors’ explanation about the abundance or lack of elements of urban life. |
| Dataset used | It correctly named the Craigslist Bargaining dataset and cited the annotated evidence. |
| Size of a dataset | It gave the size of a dataset used by another system discussed in the paper. The authors’ dataset contained 5,415 sentences. |
| Model size compared with conventional NMT | It quoted a comment about memory use. The source did not establish the requested comparison. |
| Comparison with other KB QA methods | It declined to answer, consistent with the annotations. |

One of the three answerable questions received the annotated answer with supporting evidence. The model declined one of the two unanswerable questions. This sample illustrates how an exact quotation can describe a different experiment from the one in the question. Five cases do not establish an overall accuracy rate.

## Checking whether a quotation answers the question

A second pass now evaluates each candidate against the question, the named document and its surrounding passage. The server returns only candidates that pass both the exact-quotation checks and the model’s evidence review. A reviewer can still accept the wrong study or experiment.

We first replayed the earlier candidates through Qwen3 4B locally. It accepted the correct dataset name, rejected the urban-scaling claims and rejected the non-answer about memory. It still accepted a number from the wrong system. That replay used a different model from the live service.

With the review enabled on the live Gemma service, a controlled two-document comparison returned the reference exposures of 37 and 52 milliseconds with their respective quotes. A question about the same property at a third, undocumented observatory returned no claims. Those checks exercise attribution and abstention. A larger held-out comparison of the reviewed cloud service is still needed before assigning it an accuracy figure.

## Reproduce

Download and unpack the [official QASPER test set](https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz). For this historical benchmark, check out commit `ca59479` in a separate directory, start that version of the app and run the following from its frontend directory with Chrome installed.

```sh
RAG_READER_URL=http://localhost:3000/reader node scripts/evaluate-reader.cjs /path/to/qasper-test-v0.3.json
```

The harness asks the worker actual questions, records retrieved paragraph IDs, normalises answer tokens and reports the results. To compare another revision, point the same harness at its reader.

The bounded second retrieval pass is informed by corrective retrieval research. It searches the user’s material again when the model cannot extract an answer. It never silently adds web sources to a class. A future evaluation of generated, multi-source explanations should score both the correctness and the completeness of citations at the claim level. [Corrective Retrieval Augmented Generation](https://arxiv.org/abs/2401.15884) · [ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/)

Set `RAG_EVAL_SPLIT=holdout` to reproduce the independent sample and `RAG_EVAL_WORKER=/path/to/passage-worker.js` to compare a frozen reader.
