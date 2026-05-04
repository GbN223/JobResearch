import { useState, useRef } from "react";

// Configure your custom API endpoint here
const CUSTOM_API_URL = "/api/chat"; // Change this to your custom API endpoint

interface ChatMessage {
  role: string;
  content: string | Array<{ type: string; text?: string; source?: any }>;
}

interface ChatRequestBody {
  messages: ChatMessage[];
  system?: string;
  max_tokens?: number;
  useSearch?: boolean;
  model?: string;
}

interface ChatResponse {
  content: Array<{ type: string; text: string }>;
}

const callCustomAPI = async (messages: ChatMessage[], system = "", useSearch = false): Promise<ChatResponse> => {
  const body: ChatRequestBody = {
    messages,
    system,
    max_tokens: 1000,
    useSearch,
  };
  
  const res = await fetch(CUSTOM_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  
  if (!res.ok) {
    throw new Error(`API request failed with status ${res.status}`);
  }
  
  return res.json();
};

const extractText = (data: any) =>
  (data.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");

interface BadgeProps {
  text: string;
  color?: "blue" | "green" | "amber" | "gray" | "teal" | "slate";
}

const Badge = ({ text, color = "gray" }: BadgeProps) => {
  const colors: Record<string, { bg: string; txt: string }> = {
    blue:  { bg: "#E6F1FB", txt: "#0C447C" },
    green: { bg: "#EAF3DE", txt: "#3B6D11" },
    amber: { bg: "#FAEEDA", txt: "#854F0B" },
    gray:  { bg: "#F1EFE8", txt: "#5F5E5A" },
    teal:  { bg: "#E1F5EE", txt: "#0F6E56" },
    slate: { bg: "#EDEDEA", txt: "#4A4A48" },
  };
  const c = colors[color] || colors.gray;
  return (
    <span style={{ background: c.bg, color: c.txt, fontSize: 11, padding: "2px 8px", borderRadius: 6, fontWeight: 500, whiteSpace: "nowrap" }}>
      {text}
    </span>
  );
};

interface ScoreRingProps {
  pct: number;
}

const ScoreRing = ({ pct }: ScoreRingProps) => {
  const c = pct >= 70 ? "#1D9E75" : pct >= 45 ? "#EF9F27" : "#E24B4A";
  const r = 28, circ = 2 * Math.PI * r;
  return (
    <svg width={72} height={72} viewBox="0 0 72 72" style={{ flexShrink: 0 }}>
      <circle cx={36} cy={36} r={r} fill="none" stroke="#D3D1C7" strokeWidth={6} />
      <circle cx={36} cy={36} r={r} fill="none" stroke={c} strokeWidth={6}
        strokeDasharray={circ} strokeDashoffset={circ * (1 - pct / 100)}
        strokeLinecap="round" transform="rotate(-90 36 36)" />
      <text x={36} y={41} textAnchor="middle" fontSize={14} fontWeight={500} fill={c}>{pct}%</text>
    </svg>
  );
};

interface Job {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string | null;
  requirements: string[];
  url: string;
  type: string;
  posted: string;
}

interface MatchResult {
  score: number;
  strengths: string[];
  gaps: string[];
  suggestions: string[];
}

export default function App() {
  const [keyword, setKeyword] = useState("SQL DBA");
  const [location, setLocation] = useState("Sydney");
  const [count, setCount] = useState(5);
  const [cvText, setCvText] = useState("");
  const [cvName, setCvName] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [searching, setSearching] = useState(false);
  const [matchingId, setMatchingId] = useState<number | null>(null);
  const [matchResults, setMatchResults] = useState<Record<number, MatchResult>>({});
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const handlePDF = async (file: File) => {
    setCvName(file.name);
    setCvText("");
    const reader = new FileReader();
    reader.onload = async (e) => {
      const b64 = e.target?.result?.toString().split(",")[1];
      if (!b64) return;
      try {
        const data = await callCustomAPI([{
          role: "user",
          content: [
            { type: "document", source: { type: "base64", media_type: "application/pdf", data: b64 } },
            { type: "text", text: "Extract all text from this CV/resume. Return only the raw text content, no commentary." }
          ]
        }]);
        setCvText(extractText(data));
      } catch {
        setError("Failed to read CV. Please try again.");
      }
    };
    reader.readAsDataURL(file);
  };

  const searchJobs = async () => {
    setSearching(true);
    setJobs([]);
    setMatchResults({});
    setError("");
    try {
      const today = new Date().toISOString().slice(0, 10);
      const prompt = `Today is ${today}. Search for ${count} real ${keyword} jobs in ${location}, Australia posted in the last 14 days.
Search seek.com.au, linkedin.com/jobs, and indeed.com.au.
Only include listings where you can confirm the posted date is within the last 14 days. If the posted date is unknown or older than 14 days, exclude that listing.
Return ONLY a JSON array (no markdown, no backticks):
[{"id":1,"title":"...","company":"...","location":"...","salary":"... or null","requirements":["req1","req2","req3"],"url":"...","type":"Full-time","posted":"3 days ago"}]
requirements: 3–5 key skills. posted: human-readable relative date (e.g. "today", "2 days ago", "1 week ago").`;

      const data = await callCustomAPI(
        [{ role: "user", content: prompt }],
        "You are a job search assistant. Return valid JSON arrays only. No markdown, no backticks, no commentary.",
        true
      );
      const raw = extractText(data);
      const clean = raw.replace(/```json|```/g, "").trim();
      const start = clean.indexOf("[");
      const end = clean.lastIndexOf("]") + 1;
      if (start === -1) throw new Error("No JSON array found");
      const parsed: Job[] = JSON.parse(clean.slice(start, end));
      setJobs(parsed);
      if (parsed.length === 0) setError("No recent jobs found within the last 14 days. Try a different keyword.");
    } catch {
      setError("Could not parse job results. Please try again.");
    }
    setSearching(false);
  };

  const matchCV = async (job: Job) => {
    if (!cvText) { setError("Please upload your CV first."); return; }
    setMatchingId(job.id);
    setError("");
    try {
      const prompt = `Compare this CV against the job description and return ONLY a JSON object (no markdown, no backticks):
{"score":75,"strengths":["...","..."],"gaps":["...","..."],"suggestions":["...","..."]}

CV (truncated):
${cvText.slice(0, 3000)}

Job: ${job.title} at ${job.company}
Requirements: ${job.requirements.join(", ")}

score = 0–100 integer. strengths = skills candidate has that match JD. gaps = required skills missing. suggestions = 2–3 actionable next steps.`;

      const data = await callCustomAPI(
        [{ role: "user", content: prompt }],
        "You are a career coach. Return only valid JSON, no markdown, no commentary."
      );
      const raw = extractText(data);
      const clean = raw.replace(/```json|```/g, "").trim();
      const start = clean.indexOf("{");
      const end = clean.lastIndexOf("}") + 1;
      setMatchResults(prev => ({ ...prev, [job.id]: JSON.parse(clean.slice(start, end)) }));
    } catch {
      setError("Match analysis failed. Please try again.");
    }
    setMatchingId(null);
  };

  const typeColor = (t: string) => t.includes("Full") ? "blue" : t.includes("Part") ? "amber" : t.includes("Contract") ? "green" : "gray";

  return (
    <div style={{ padding: "1.5rem 0", fontFamily: "var(--font-sans)", color: "var(--color-text-primary)", maxWidth: 800 }}>
      <h2 style={{ fontSize: 20, fontWeight: 500, margin: "0 0 1.25rem" }}>Job search + CV match</h2>

      {/* Search controls */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto auto", gap: 10, marginBottom: 10, alignItems: "end" }}>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Keyword</label>
          <input value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Location</label>
          <input value={location} onChange={e => setLocation(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "block", marginBottom: 4 }}>Results</label>
          <select value={count} onChange={e => setCount(Number(e.target.value))} style={{ width: 72 }}>
            {[3, 5, 8, 10].map(n => <option key={n}>{n}</option>)}
          </select>
        </div>
        <button onClick={searchJobs} disabled={searching} style={{ alignSelf: "end", padding: "0 20px", height: 36 }}>
          {searching ? "Searching..." : "Search"}
        </button>
      </div>

      {/* CV upload */}
      <div style={{ marginBottom: "1.25rem", display: "flex", alignItems: "center", gap: 10 }}>
        <input type="file" accept=".pdf" ref={fileRef} style={{ display: "none" }} onChange={e => e.target.files && e.target.files[0] && handlePDF(e.target.files[0])} />
        <button onClick={() => fileRef.current?.click()} style={{ fontSize: 13, padding: "0 16px", height: 32 }}>
          Upload CV (PDF)
        </button>
        {cvName && !cvText && <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>Reading {cvName}...</span>}
        {cvText && <span style={{ fontSize: 12, color: "var(--color-text-success)" }}>✓ {cvName} ready</span>}
      </div>

      {error && <p style={{ color: "var(--color-text-danger)", fontSize: 13, marginBottom: 12 }}>{error}</p>}

      {searching && (
        <div style={{ textAlign: "center", padding: "2.5rem", color: "var(--color-text-secondary)", fontSize: 13 }}>
          Searching for {keyword} jobs in {location} posted in the last 14 days...
        </div>
      )}

      {/* Job cards */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {jobs.map(job => {
          const match = matchResults[job.id];
          const isMatching = matchingId === job.id;
          return (
            <div key={job.id} style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1rem 1.25rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* Title row */}
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 3 }}>
                    <span style={{ fontSize: 15, fontWeight: 500 }}>{job.title}</span>
                    {job.type && <Badge text={job.type} color={typeColor(job.type)} />}
                  </div>
                  {/* Meta row */}
                  <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 8, display: "flex", flexWrap: "wrap", gap: "0 12px" }}>
                    <span>{job.company}</span>
                    <span>{job.location}</span>
                    {job.salary && <span style={{ color: "var(--color-text-success)" }}>{job.salary}</span>}
                    {job.posted && <span style={{ color: "var(--color-text-secondary)" }}>🕐 {job.posted}</span>}
                  </div>
                  {/* Requirements */}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 10 }}>
                    {(job.requirements || []).map((r, i) => <Badge key={i} text={r} color="teal" />)}
                  </div>
                  {/* Actions */}
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {job.url && job.url !== "null" && (
                      <a href={job.url} style={{ fontSize: 12, color: "var(--color-text-info)" }} target="_blank" rel="noreferrer">View job ↗</a>
                    )}
                    <button onClick={() => matchCV(job)} disabled={isMatching || !!matchingId} style={{ fontSize: 12, padding: "0 12px", height: 28 }}>
                      {isMatching ? "Analysing..." : match ? "Re-match CV" : "Match my CV"}
                    </button>
                  </div>
                </div>
                {match && <ScoreRing pct={match.score} />}
              </div>

              {/* Match result panel */}
              {match && (
                <div style={{ marginTop: 12, borderTop: "0.5px solid var(--color-border-tertiary)", paddingTop: 12, display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                  <div>
                    <p style={{ fontSize: 11, fontWeight: 500, color: "var(--color-text-success)", margin: "0 0 6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Strengths</p>
                    {(match.strengths || []).map((s, i) => <p key={i} style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 4px" }}>+ {s}</p>)}
                  </div>
                  <div>
                    <p style={{ fontSize: 11, fontWeight: 500, color: "var(--color-text-danger)", margin: "0 0 6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Gaps</p>
                    {(match.gaps || []).map((g, i) => <p key={i} style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 4px" }}>− {g}</p>)}
                  </div>
                  <div>
                    <p style={{ fontSize: 11, fontWeight: 500, color: "var(--color-text-info)", margin: "0 0 6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Suggestions</p>
                    {(match.suggestions || []).map((s, i) => <p key={i} style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 4px" }}>{s}</p>)}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
