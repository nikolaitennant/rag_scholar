# How well does the browser reader find evidence?

For a source-backed question, retrieval and answer selection can fail independently. This check measures both. It covers the free browser reader deployed with RAG Scholar. The local generative service and the iPhone reader use different models.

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

## Reproduce

Download and unpack the [official QASPER test set](https://qasper-dataset.s3.us-west-2.amazonaws.com/qasper-test-and-evaluator-v0.3.tgz). Start the app and run the following from the frontend directory, with Chrome installed.

```sh
RAG_READER_URL=http://localhost:3001/reader node scripts/evaluate-reader.cjs /path/to/qasper-test-v0.3.json
```

The harness asks the worker actual questions, records retrieved paragraph IDs, normalises answer tokens and reports the results. To compare another revision, point the same harness at its reader.

The bounded second retrieval pass is informed by corrective retrieval research. It searches the user’s material again when the model cannot extract an answer. It never silently adds web sources to a class. A future evaluation of generated, multi-source explanations should score both the correctness and the completeness of citations at the claim level. [Corrective Retrieval Augmented Generation](https://arxiv.org/abs/2401.15884) · [ALCE citation evaluation](https://aclanthology.org/2023.emnlp-main.398/)
