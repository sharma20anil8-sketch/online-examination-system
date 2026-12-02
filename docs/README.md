# Online Examination System (OES) — Project Documentation

Complete technical and academic documentation for the **Online Examination System (OES)** implemented in `/Users/anilsharma/Desktop/Se project 2` using Next.js `16.4.6`, React `19.3.0`, TypeScript, Tailwind CSS, PostgreSQL `16`, and Prisma ORM `6.19.2`.

## Documentation Index

| Document | Deliverables Covered | Summary |
| :--- | :--- | :--- |
| [01-SRS.md](./01-SRS.md) | 1. Software Requirements Specification | Scope, actors, functional & non-functional requirements, business rules (`BR-03`, `BR-05`, `BR-08`, `BR-10`, `BR-13`), and system constraints |
| [02-ARCHITECTURE-AND-STACK.md](./02-ARCHITECTURE-AND-STACK.md) | 2. System Architecture & Technology Stack | Layered full-stack architecture, Next.js App Router + `proxy.ts` security boundary, dependencies, and runtime design |
| [03-DATABASE-DESIGN.md](./03-DATABASE-DESIGN.md) | 3. Database Design & ER Diagram | Full Mermaid ER diagram of all 14 Prisma models, 11 enums, indexes, unique keys, and referential integrity |
| [04-DFD-AND-UML.md](./04-DFD-AND-UML.md) | 4–7. DFDs & UML Diagrams | Level 0 DFD, Level 1 DFD, Use-Case Diagram, Examination Activity Diagram, and Submission & Evaluation Sequence Diagram |
| [05-MODULE-DESCRIPTIONS.md](./05-MODULE-DESCRIPTIONS.md) | 8. Module Descriptions | Detailed component and server responsibilities for Admin, Examiner, Candidate, Auth, Engine, Evaluation, and Sweep modules |
| [06-API-DOCUMENTATION.md](./06-API-DOCUMENTATION.md) | 9. API Documentation | Method, auth, RBAC, payloads, status codes, and Phase 5.1 answer-key filtering rules across all `/api/*` routes |
| [07-TESTING-AND-VERIFICATION.md](./07-TESTING-AND-VERIFICATION.md) | 10–11. Testing & Known Limitations | Unit tests (`36/36`), build/lint/typecheck results, live Phase 5.1 verification PASS summary, unexecuted load test scope, and limitations |
| [08-USER-MANUAL.md](./08-USER-MANUAL.md) | 12. User Manual | Docker/PostgreSQL setup, environment configuration, demo accounts, and step-by-step usage per role |
| [09-BTECH-PROJECT-REPORT.md](./09-BTECH-PROJECT-REPORT.md) | 13–14. Final B.Tech Report & Viva Q&A | Formatted B.Tech chapter structure (Abstract through References) and implementation-grounded viva questions & answers |
| [DEMO_RUNBOOK.md](./DEMO_RUNBOOK.md) | Operational Demo Script | Existing setup quickstart, production notes, and 4-part live walkthrough script |
