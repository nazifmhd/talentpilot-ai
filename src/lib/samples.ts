// Example CVs and a hiring brief used by the guided scenarios and the
// evaluation. All people, employers and contact details are fictional.

export const SAMPLE_BRIEF = `We're hiring a Senior Backend Engineer to join our Payments Platform team in Manchester — hybrid, 2 days a week in the office.
Must have 5+ years of Go building payment services, plus strong PostgreSQL and Kafka experience.
Kubernetes and AWS are essential for this role.
Terraform would be a bonus, and Python is a plus.
Salary £85k–£100k depending on experience.
Ideally someone who can start within 8 weeks.
We'd love a young, energetic digital native who fits in with the lads.`;

export interface SampleCv {
  key: string;
  fileName: string;
  label: string;
  text: string;
}

export const SAMPLE_CVS: SampleCv[] = [
  {
    key: "amara",
    fileName: "Amara_Osei_CV.txt",
    label: "Amara Osei — backend engineer, payments",
    text: `AMARA OSEI
Senior Backend Engineer
Manchester · amara.osei@example.net · +44 7700 900481
Work preference: Hybrid
Notice period: 4 weeks · Salary expectation: £95,000

PROFILE
Backend engineer with eleven years' experience building high-volume payment and ledger services in Go. I enjoy turning messy, mission-critical systems into simple, observable ones.

EXPERIENCE
Senior Backend Engineer, Lumora Pay (Mar 2021 – Present)
- Lead engineer on the card acquiring platform: Go microservices processing 40M transactions a month.
- Designed an idempotent payment ledger on PostgreSQL with Kafka event streaming between services.
- Moved 30 services to Kubernetes (EKS) on AWS, managed with Terraform; cut deploy time from 40 to 6 minutes.
- Mentor four engineers and run the team's on-call rota.

Backend Engineer, Brightline Commerce (Jun 2017 – Feb 2021)
- Built checkout and refunds services in Go and Python; owned PCI scope reduction work.
- Introduced CI/CD with GitHub Actions and Docker for 12 services.

Software Developer, Kettle & Finch Digital (Sep 2015 – May 2017)
- Built internal tools in Python and SQL for retail clients.

EDUCATION
BSc Computer Science, University of Salford

Skills: Go (6 yrs), PostgreSQL, Kafka, Kubernetes, AWS, Terraform, Python, Docker, CI/CD, Microservices, Payments
Certifications: AWS Solutions Architect, CKA (Kubernetes)`,
  },
  {
    key: "ben",
    fileName: "Ben_Hartley_CV.txt",
    label: "Ben Hartley — JVM engineer, open to relocating",
    text: `Ben Hartley
Lead Software Engineer
Leeds · ben.hartley@example.org · +44 7700 900733
Work preference: Hybrid — happy to relocate to Manchester
Notice period: 8 weeks
Salary expectation: £105,000

EXPERIENCE
Lead Software Engineer, Orrin Bank (Jan 2019 – Present)
- Lead a team of six building payment orchestration services in Kotlin and Java (Spring Boot).
- Event-driven architecture with Kafka; PostgreSQL and Oracle data stores.
- Services run on AWS with Docker and Kubernetes.
Software Engineer, Fenwick Insurance (Jul 2014 – Dec 2018)
- Java microservices for policy administration; introduced Jenkins CI/CD.

EDUCATION
MEng Software Engineering, University of Leeds

Skills: Java (10 yrs), Kotlin (5 yrs), Kafka, PostgreSQL, AWS, Docker, Kubernetes, Payments, People Management
Certifications: Scrum Master (PSM)`,
  },
  {
    key: "chloe",
    fileName: "Chloe_Nguyen_CV.txt",
    label: "Chloe Nguyen — Python developer, remote",
    text: `Chloe Nguyen
Python Developer
London · chloe.nguyen@example.com · +44 7700 900215
Work preference: Remote
Notice period: 4 weeks · Expecting £80k

EXPERIENCE
Python Developer, Tallyfield (Apr 2021 – Present)
- Build REST APIs in Python (Django, FastAPI) backed by PostgreSQL.
- Containerised services with Docker; deploy through GitLab CI.
Junior Developer, Pebblestone Agency (Sep 2019 – Mar 2021)
- Built client websites in JavaScript and React; SQL reporting.

EDUCATION
BSc Mathematics, Queen Mary University of London

Skills: Python (4 yrs), PostgreSQL, Docker, CI/CD, JavaScript, React, SQL`,
  },
  {
    key: "duplicate",
    fileName: "M_Doyle_Resume.txt",
    label: "Marcus Doyle — already in the database",
    text: `Marcus Doyle
DevOps Engineer
Bristol · marcus.doyle@example.net · +44 7700 900372
Work preference: Remote
Notice period: 1 month

EXPERIENCE
DevOps Engineer, Saltmarsh Cloud (Feb 2020 – Present)
- Run Kubernetes clusters on Azure and AWS with Terraform; built CI/CD in GitHub Actions.
Systems Engineer, Harbourline IT (Jan 2016 – Jan 2020)
- Windows and Linux estate, Docker adoption, monitoring.

Skills: Kubernetes, Terraform, AWS, Azure, Docker, CI/CD`,
  },
];
