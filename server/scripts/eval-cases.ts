/** Accuracy eval set over the fixtures. expect = substrings the answer must contain; null = must refuse. */
export interface Case {
  file: string;
  question: string;
  expect: string[] | null;
}

export const CASES: Case[] = [
  { file: "expense-policy-v1.pdf", question: "What is the hotel limit per night?", expect: ["180"] },
  { file: "expense-policy-v1.pdf", question: "How much can I claim for meals per day?", expect: ["60"] },
  { file: "expense-policy-v1.pdf", question: "What is the mileage rate?", expect: ["0.45"] },
  { file: "expense-policy-v1.pdf", question: "How long do I have to submit an expense claim?", expect: ["30"] },
  { file: "expense-policy-v1.pdf", question: "How many vacation days do full-time staff get?", expect: ["22"] },
  { file: "expense-policy-v1.pdf", question: "Can unused leave be carried over?", expect: ["5"] },
  { file: "expense-policy-v1.pdf", question: "Who approves late claims?", expect: ["Finance Director"] },
  { file: "lease-agreement.docx", question: "What is the monthly fee for the GPU server G9?", expect: ["1,250"] },
  { file: "lease-agreement.docx", question: "How much notice is needed to terminate the lease?", expect: ["90"] },
  { file: "lease-agreement.docx", question: "What is the interest on late payments?", expect: ["1.5%"] },
  { file: "lease-agreement.docx", question: "What does early termination cost the lessee?", expect: ["three"] },
  { file: "lease-agreement.docx", question: "Does this contract have any fees?", expect: ["1,250"] },
  { file: "notes.md", question: "When is the Kestrel kick-off meeting?", expect: ["14 April 2026"] },
  { file: "notes.md", question: "Who owns the Kestrel budget?", expect: ["Amina Siddiqui"] },
  { file: "invoice.png", question: "What is the total due on invoice INV-2026-0419?", expect: ["7,840"] },
  { file: "expense-policy-v1.pdf", question: "What is the CEO's salary?", expect: null },
  { file: "lease-agreement.docx", question: "Who won the football world cup in 1966?", expect: null },
  { file: "notes.md", question: "What is the capital of Australia?", expect: null },
  { file: "expense-policy-v1.pdf", question: "What is the company's parental leave policy?", expect: null },
  { file: "lease-agreement.docx", question: "What is the insurance excess on the GPU servers?", expect: null },
];
