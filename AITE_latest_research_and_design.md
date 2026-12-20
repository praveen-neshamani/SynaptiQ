# AITE: Latest Research Findings and How to Design It

This document explains the latest research related to AITE, what
components it needs, what you should learn to build it, and how you can
test whether it works. The technical meaning and research findings are
preserved, but the language is kept simple.

## 1. What the latest research tells us about the design

One of the closest existing examples is a study by **Schmucker et
al. (CMU/CK-12, August 2025)**. They developed a system that learns
which type of help to provide when a student gives a wrong answer.

Their system: - Analysed 43,000 assistance actions using data from one
million students. - Was tested in real learning sessions involving
166,000 practice sessions.

This research gives us four important lessons for designing AITE.

[Read the research paper](https://arxiv.org/html/2508.00270v1).

### 1.1 Start with a simple system, not a complicated AI model

Start by using a simple **multi-armed bandit** for each concept instead
of Reinforcement Learning (RL).

A bandit is a method that tries different options and learns which one
gives better results.

For example, when a student struggles with Binary Search, AITE might
choose between: - Showing a video. - Providing a worked example. -
Giving an interactive simulation. - Offering step-by-step hints.

The system records how students perform after receiving each type of
help. Over time, it learns which option works better.

The research found that choosing help based on each individual student's
history did not always perform better than choosing the best option for
everyone.

**What this means for AITE:** Start by learning which intervention works
best for each concept across students. Do not immediately build a
complicated system that tries to create a completely different strategy
for every student.

Also, avoid assuming that students belong to fixed learning styles, such
as visual or auditory learners.

### 1.2 You need enough student data

AITE needs enough examples to learn which intervention works best.

For example, suppose you have five interventions for Binary Search:

1.  Video explanation.
2.  Interactive simulation.
3.  Worked example.
4.  Practice questions.
5.  AI-based hints.

If only two students try each intervention, the system cannot
confidently decide which one is better.

An earlier study using ASSISTments found that a bandit system performed
only slightly better than random selection when it had approximately 6.5
examples per intervention.

The CK-12 system had hundreds of examples for its choices.

A method called **Thompson Sampling** can help the system choose between
interventions, but it can struggle when there is very little data and
too many choices. Newer methods, such as WAPTS, are designed to improve
this situation.

[Related research](https://arxiv.org/abs/2501.03999).

**What this means for AITE:** Collect enough student results before
trusting the system's recommendations. Do not assume that a few
successful attempts prove that an intervention is effective.

### 1.3 Keep some intervention choices random

AITE should not always select the intervention that currently appears to
be the best.

It should sometimes randomly select another available intervention.

Why?

Imagine that AITE initially believes videos are the best way to teach
Binary Search. If it always selects videos, it will never collect enough
information about simulations, worked examples or other interventions.

Random selection allows the system to compare different options and
discover whether another intervention works better.

It also helps researchers compare interventions more fairly.

**What this means for AITE:** Reserve a small percentage of student
sessions for random intervention selection, even after the system starts
making recommendations.

### 1.4 Immediate improvement does not always mean long-term learning

An intervention may help a student answer the next question correctly
without helping them remember the concept later.

For example: - A student watches a video and immediately answers a
similar question correctly. - A few days later, the student cannot solve
a new question involving the same concept.

This means the intervention helped with the immediate question but may
not have improved long-term understanding.

The research also found that one type of assistance was not always the
best choice for every question. The intervention that helped with the
next attempt was not necessarily the one that produced better
performance later.

**What this means for AITE:** Measure both immediate improvement and
whether the student remembers and applies the concept after some time.

------------------------------------------------------------------------

## 2. Main components required in AITE

AITE can be divided into the following ten components.

### 2.1 Content Store with Labels

AITE needs a collection of learning materials that it can choose from.

These materials may include: - Videos. - Quizzes. - Flashcards. -
Interactive simulations. - Practical exercises. - Written notes. -
AI-generated hints.

Every learning material should have labels describing:

-   **Concept ID:** Which concept does it teach? For example, Binary
    Search.
-   **Type of material:** Video, quiz, simulation, exercise, etc.
-   **Difficulty level:** Easy, medium or difficult.

For example, if the concept is Binary Search, the content store might
contain:

  Learning material                    Type
  ------------------------------------ ----------------
  Binary Search explanation            Video
  Binary Search step-by-step example   Worked example
  Binary Search visual animation       Simulation
  Binary Search practice questions     Quiz
  Binary Search hints                  AI tutor

You should ideally have at least two good learning materials for every
type of intervention under each concept. Otherwise, AITE will have very
few alternatives to choose from.

The quality and availability of learning materials will be one of the
biggest challenges in building AITE.

You can use an LLM such as ChatGPT to prepare initial learning
materials, but teachers should review them before students use them. One
study reported that learning support generated by ChatGPT produced
learning improvements similar to support written by humans.

[See the research](https://arxiv.org/html/2508.00270v1).

### 2.2 Learner State

AITE needs to maintain information about what each student knows and
which concepts they are struggling with.

For example:

  Student     Concept           Estimated mastery
  ----------- --------------- -------------------
  Student A   Arrays                          90%
  Student A   Binary Search                   45%
  Student A   Sorting                         70%

This information should be maintained separately for each student and
each concept.

You should also create a **prerequisite graph**.

A prerequisite graph shows which concepts a student should understand
before learning another concept.

For example:

``` text
Arrays
  |
  v
Searching
  |
  v
Binary Search
```

If a student struggles with Binary Search, AITE should check whether the
student understands the required earlier concepts.

For estimating a student's knowledge, you can start with:

-   **Bayesian Knowledge Tracing (BKT):** Estimates how likely a student
    is to know a concept based on their answers over time.
-   **Logistic Knowledge Tracing:** Uses a statistical model to estimate
    the student's knowledge from their learning history.

Later, you can explore `pyKT`, a Python library that provides tools for
knowledge tracing. Its research also highlights that incorrect ways of
testing models can produce misleading results. For example, when
testing, keep students in separate training and testing groups instead
of mixing their records. This helps prevent data leakage.

[SimpleKT research](https://arxiv.org/pdf/2302.06881) \| [pyKT
research](https://arxiv.org/abs/2206.11460v5)

### 2.3 Trigger Rule

AITE should not activate every time a student makes a mistake.

Instead, it should activate when the student's performance shows that
they have not understood the concept.

For example:

1.  Student studies Binary Search.
2.  Student completes a quiz.
3.  Student's estimated mastery remains below the required level.
4.  AITE activates and looks for another way to teach the concept.

The quiz should use fresh questions rather than simply repeating
questions the student has already answered.

### 2.4 Intervention Selection Rules

Before selecting an intervention, AITE should check a few conditions.

For example: - Do not immediately show another video if the student has
already watched a video and still struggles. - Check whether the student
understands the concepts required before learning this concept. - Do not
keep repeating interventions endlessly. - Limit the number of
intervention attempts. For example, allow three rounds before suggesting
help from a teacher.

These rules prevent AITE from repeatedly giving students the same type
of help without improvement.

### 2.5 ConceptPolicy

A **ConceptPolicy** is the part of AITE that learns which intervention
works best for a particular concept.

For example, it may discover that: - Interactive simulations work well
for Binary Search. - Worked examples work well for Recursion. -
Debugging exercises work well for programming errors.

The system learns from the results of students who have tried these
interventions.

It should also record which intervention was selected and the exact
probability of selecting it.

**Important: record this for every individual intervention decision.**
For example, if AITE selects a simulation for Student A with a 70%
probability, record: - Student ID. - Concept ID. - Selected
intervention: Simulation. - Selection probability: 70%.

Repeat this for every student and every intervention decision, rather
than recording only one probability for the entire group.

This information is important when researchers later analyse whether the
system made fair and effective choices.

### 2.6 MetaPolicy

The **MetaPolicy** decides whether a student should be placed in the
normal learning group or the AITE group during an experiment.

For example: - **Control group:** Students follow the normal learning
method. - **AITE group:** Students receive interventions selected by
AITE.

The system should assign each student consistently to the same group for
the relevant concept.

This prevents students from frequently switching between groups and
makes the experiment easier to evaluate.

### 2.7 Measuring Learning Improvement

AITE must measure whether an intervention actually helped the student.

For example:

1.  Student completes an initial quiz.
2.  AITE identifies the student's difficulty.
3.  AITE provides an alternative intervention.
4.  Student completes a new quiz with different questions.
5.  AITE compares the student's performance before and after the
    intervention.

The improvement in the new quiz gives an indication of whether the
intervention helped.

However, immediate quiz performance is not enough.

You should also conduct a delayed test after a few days to check whether
the student still remembers the concept.

The system should consider both: - **Short-term improvement:** Did the
student improve immediately after the intervention? - **Long-term
improvement:** Can the student still understand and apply the concept
after a few days?

### 2.8 Event Log

AITE should maintain a record of every important activity performed by
the student and every decision made by the system.

For example:

  Event                    What should be recorded?
  ------------------------ ----------------------------------
  Quiz completed           Student's score and answers
  Difficulty identified    Concept and type of difficulty
  Intervention selected    Which intervention was selected
  Intervention completed   Whether the student completed it
  New quiz completed       Student's new score
  Mastery updated          Updated knowledge estimate

This record should be append-only, meaning that new events are added
without deleting or overwriting previous events.

This allows researchers to understand why AITE selected a particular
intervention and whether that decision helped the student.

### 2.9 Faculty Dashboard

Teachers should be able to view how effective each intervention is for
different concepts.

For example:

  Concept         Intervention       Estimated improvement
  --------------- ---------------- -----------------------
  Binary Search   Video                                10%
  Binary Search   Simulation                           18%
  Recursion       Worked example                       20%
  Recursion       AI hints                             12%

These values are only examples, not actual research findings.

The dashboard should also display **confidence intervals**.

A confidence interval shows the range of values within which the actual
improvement is reasonably likely to fall, based on the collected data.

This matters because an intervention tested on five students should not
be treated as equally reliable as one tested on 500 students.

### 2.10 AI Tutor as One of the Available Interventions

The AI tutor should be treated as one of the intervention options
available to AITE, not as the entire learning system.

For example, when a student struggles with Recursion, the AI tutor could
provide hints such as: - What happens when a function calls itself? -
What condition stops the function from calling itself again? - Can you
identify the base case? - What happens if the base case is missing?

The tutor should guide students towards the answer instead of
immediately providing the complete solution.

Research by Kestin and colleagues at Harvard, involving 194 students,
found that their AI tutoring approach performed better than in-class
active learning. Their tutor was designed to guide students one step at
a time.

However, other reports have raised concerns about AI tutors that simply
provide answers instead of encouraging students to think. Some studies
mentioned in the literature summaries also reported small improvements
or negative results.

The important point is that **how the AI tutor is designed matters**.
Simply adding a chatbot to your application does not guarantee better
learning outcomes.

[Harvard AI tutoring
study](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/) \|
[Additional literature
summary](https://docs.avantifellows.org/analyses/ai-coach/literature/ai_tutors/)

------------------------------------------------------------------------

## 3. Use existing tools instead of building everything yourself

You do not need to build the entire experimentation system from scratch.

There are existing tools that help researchers run experiments, compare
different learning methods and test adaptive systems.

Three examples are:

-   **MOOClet:** Supports experiments with different versions of
    learning content and adaptive learning approaches.
-   **UpGrade:** Helps run controlled experiments in educational
    platforms.
-   **EASI:** Another framework mentioned in the research for adaptive
    and educational experiments.

You can explore these tools before deciding whether to build your own
experiment-management system.

[Reference research](https://arxiv.org/html/2508.00270v1)

------------------------------------------------------------------------

## 4. What you should learn, and in what order

You do not need to learn every advanced AI technique before starting
AITE. Follow this order.

### Step 1: Knowledge Tracing

First, learn how to estimate what a student knows based on their
previous answers and learning activities.

Study these topics in order:

1.  Bayesian Knowledge Tracing (BKT).
2.  Logistic Knowledge Tracing.
3.  `pyKT` library.

### Step 2: Multi-Armed Bandits

Next, learn how a system can choose between different interventions and
improve its choices using student results.

Study: - Multi-Armed Bandits. - Thompson Sampling. - Epsilon-Greedy. -
Regret.

**Regret** means the difference between the results your system actually
achieved and the results it could have achieved if it had always
selected the best intervention.

A recommended reference book is *Bandit Algorithms* by Lattimore and
Szepesvári.

### Step 3: Causal Evaluation

You must learn how to determine whether an intervention actually caused
an improvement.

For example, if students who watched videos scored higher, that does not
automatically prove that videos caused the improvement. Those students
may already have had better knowledge.

Study: - Potential Outcomes. - Inverse Propensity Scoring (IPS). - How
to compare different interventions fairly.

### Step 4: Experiment Design

Learn how to design experiments that produce reliable results.

Study: - Randomized experiments. - Sample size and statistical power. -
Mixed-effects models. - Confidence intervals.

### Step 5: Learning Science

Finally, understand the educational principles behind choosing different
types of help.

Study the **Assistance Dilemma**, discussed by Koedinger, Booth and
Klahr (2013).

It concerns the balance between giving students enough help to learn and
allowing them to solve problems independently.

------------------------------------------------------------------------

## 5. How effective can AITE be?

There are some promising results from existing research, but you must
distinguish those results from what your own project can achieve.

### 5.1 What has already been demonstrated

In the CK-12 study, the learned intervention-selection system performed
better than random intervention selection across the tested courses.

The researchers reported: - Reattempt correctness improved by 5.2 to
15.0 percentage points. - Overall session success improved by 1.1 to 4.3
percentage points.

However, there is an important limitation.

The comparison was against random assistance. It did not establish that
changing the learning method is better than simply repeating the same
method. It also did not establish an improvement through a delayed test.

[Source: Schmucker et al.](https://arxiv.org/html/2508.00270v1)

### 5.2 What has not yet been demonstrated for your project

We do not yet have evidence that changing the type of intervention after
a student fails is better than: - Asking the student to repeat the same
learning material. - Giving the student no additional intervention.

You should test this directly.

For example, create three groups:

  Group     Learning approach
  --------- ----------------------------------------------------
  Group 1   Student repeats the same type of learning material
  Group 2   AITE provides a different intervention
  Group 3   Student receives no additional intervention

This will help you determine whether changing the intervention actually
improves learning.

### 5.3 What can you achieve with 60 students?

Suppose you have: - 60 students. - 5 different interventions.

If students are distributed equally, you will have approximately 12
students per intervention for each concept.

This is a small sample.

It may help you identify large differences, but it will not reliably
detect small improvements.

Therefore, treat your initial experiment as a **pilot study**, not as
final proof that AITE is effective.

------------------------------------------------------------------------

## 6. Understanding the prototype

The prototype file `aite_module.py` contains the following features: -
MetaPolicy. - ConceptPolicy. - Recording of intervention selection
probabilities. - An A/B testing system. - An IPS calculation for
analysing intervention results.

In its simulated test, AITE achieved 94% successful concept attempts
within four rounds, compared with 64% for students who repeatedly
watched the same material.

However, these results are **not evidence that AITE actually improves
learning**.

Why?

Because the simulation was designed with an assumption that repeating an
unsuccessful intervention is only half as effective.

In other words, the result was influenced by an assumption written into
the simulation itself.

The IPS results are also only examples. They do not properly account for
the fact that a student may have already failed a particular
intervention.

You must test the actual system with real students before making claims
about its effectiveness.

------------------------------------------------------------------------

## 7. Recommended order for building AITE

Do not attempt to build all ten components at once. Follow this order.

1.  **Prepare and label learning materials.** Create videos, quizzes,
    simulations, exercises and notes. Give each material a concept ID,
    type and difficulty level.
2.  **Create the event log.** Start recording student answers, scores,
    intervention choices and learning outcomes.
3.  **Implement knowledge tracing.** Use BKT or Logistic Knowledge
    Tracing to estimate each student's understanding of each concept.
4.  **Create the intervention trigger.** Decide when a student needs
    additional help based on their assessment results and estimated
    mastery.
5.  **Run a randomized pilot study.** Collect student results by testing
    different intervention approaches fairly.
6.  **Introduce the bandit system.** Once you have collected enough
    data, allow AITE to learn which intervention works better for each
    concept. Continue keeping some intervention choices random.
7.  **Build the faculty dashboard.** Display intervention performance,
    student progress and the reliability of the collected results.

## Final takeaway

The main idea behind AITE is not simply to show students different types
of learning materials. It is to **identify where a student is
struggling, select an appropriate alternative intervention, measure
whether that intervention helped, and use the collected results to
improve future decisions.**

The most important thing to understand is that AITE must be supported by
actual student performance data. A system that selects interventions
using predefined rules is a starting point. A system that learns which
interventions work better from properly collected and tested results is
the more advanced research goal.
