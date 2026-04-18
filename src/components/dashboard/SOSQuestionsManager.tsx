/**
 * SOSQuestionsManager — CRUD complet pour les questions SOS dynamiques
 * Avec onglets par template, preview mobile, gestion conditionnelle, multilingue
 */

import { useState, useMemo } from "react";
import { useSOSQuestions, useSOSQuestionsAudit } from "@/hooks/useSOSQuestions";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import {
  Plus, Pencil, Trash2, ChevronUp, ChevronDown, Eye, EyeOff,
  Save, X, GripVertical, Smartphone, History, Globe, AlertTriangle,
  MessageSquare, CheckCircle2, ToggleLeft, ArrowRight,
} from "lucide-react";
import { SOSGravityScore } from "./SOSGravityScore";

// Types
export interface SOSQuestionOption {
  label: string;
  weight: number;
}

export interface SOSQuestion {
  id: string;
  question_key: string;
  question_text: string;
  question_type: string;
  options: SOSQuestionOption[];
  display_order: number;
  is_active: boolean;
  is_required: boolean;
  category: string;
  template: string;
  parent_question_key: string | null;
  show_if_answer: string[] | null;
  translations: Record<string, { text: string; options?: string[] }>;
  created_at: string;
  updated_at: string;
}

const TEMPLATES = [
  { key: "default", label: "Général" },
  { key: "medical", label: "Médical" },
  { key: "incendie", label: "Incendie" },
  { key: "agression", label: "Agression" },
  { key: "accident", label: "Accident" },
];

const QUESTION_TYPES = [
  { value: "single_choice", label: "Choix unique" },
  { value: "multiple_choice", label: "Choix multiple" },
  { value: "boolean", label: "Oui / Non" },
  { value: "text", label: "Texte libre" },
];

const CATEGORIES = [
  { value: "triage", label: "Triage" },
  { value: "identification", label: "Identification" },
  { value: "localisation", label: "Localisation" },
  { value: "contexte", label: "Contexte" },
];

// ─── QuestionForm ────────────────────────────────────────────────────────────

interface QuestionFormProps {
  question?: SOSQuestion | null;
  allQuestions: SOSQuestion[];
  template: string;
  onSave: () => void;
  onCancel: () => void;
}

function QuestionForm({ question, allQuestions, template, onSave, onCancel }: QuestionFormProps) {
  const [key, setKey] = useState(question?.question_key || "");
  const [text, setText] = useState(question?.question_text || "");
  const [type, setType] = useState(question?.question_type || "single_choice");
  const [options, setOptions] = useState<SOSQuestionOption[]>(
    question?.options || [{ label: "", weight: 0 }]
  );
  const [isRequired, setIsRequired] = useState(question?.is_required ?? false);
  const [category, setCategory] = useState(question?.category || "triage");
  const [parentKey, setParentKey] = useState(question?.parent_question_key || "");
  const [showIfAnswer, setShowIfAnswer] = useState<string>(
    question?.show_if_answer?.join(", ") || ""
  );
  const [translations, setTranslations] = useState<Record<string, { text: string; options?: string[] }>>(
    question?.translations || {}
  );
  const [saving, setSaving] = useState(false);

  // Languages for translation (4 langues nationales RDC + anglais)
  const langs = [
    { code: "en", label: "English" },
    { code: "ln", label: "Lingala" },
    { code: "sw", label: "Swahili" },
    { code: "ts", label: "Tshiluba" },
    { code: "kg", label: "Kikongo" },
  ];

  const parentQuestions = allQuestions.filter(q => q.question_key !== question?.question_key);

  const handleSave = async () => {
    if (!key.trim() || !text.trim()) {
      toast.error("La clé et le texte sont obligatoires");
      return;
    }
    setSaving(true);

    const parsedShowIf = showIfAnswer.trim()
      ? showIfAnswer.split(",").map(s => s.trim()).filter(Boolean)
      : null;

    const maxOrder = allQuestions
      .filter(q => q.template === template)
      .reduce((max, q) => Math.max(max, q.display_order), 0);

    const payload = {
      question_key: key.trim(),
      question_text: text.trim(),
      question_type: type,
      options: (type === "text") ? [] : options.filter(o => o.label.trim()),
      is_required: isRequired,
      category,
      template,
      parent_question_key: parentKey || null,
      show_if_answer: parsedShowIf,
      translations,
      display_order: question?.display_order ?? maxOrder + 1,
    };

    if (question) {
      const { error } = await supabase.from("sos_questions").update(payload as any).eq("id", question.id);
      if (error) { toast.error(error.message); setSaving(false); return; }
      toast.success("Question mise à jour");
    } else {
      const { error } = await supabase.from("sos_questions").insert(payload as any);
      if (error) { toast.error(error.message); setSaving(false); return; }
      toast.success("Question créée");
    }

    setSaving(false);
    onSave();
  };

  return (
    <div className="bg-card border border-border rounded-lg p-4 space-y-4">
      <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
        <MessageSquare className="w-4 h-4 text-primary" />
        {question ? "Modifier la question" : "Nouvelle question"}
      </h3>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-[11px]">Clé technique *</Label>
          <Input value={key} onChange={e => setKey(e.target.value)} placeholder="ex: victime_consciente" className="h-8 text-xs" disabled={!!question} />
        </div>
        <div>
          <Label className="text-[11px]">Type de question</Label>
          <select value={type} onChange={e => setType(e.target.value)} className="w-full h-8 text-xs rounded-md border border-input bg-background px-2">
            {QUESTION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </div>

      <div>
        <Label className="text-[11px]">Texte de la question (FR) *</Label>
        <Input value={text} onChange={e => setText(e.target.value)} placeholder="ex: La victime est-elle consciente ?" className="h-8 text-xs" />
      </div>

      {type !== "text" && (
        <div>
          <Label className="text-[11px]">Options de réponse</Label>
          <div className="space-y-1.5">
            {options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  value={opt.label}
                  onChange={e => {
                    const newOpts = [...options];
                    newOpts[i] = { ...newOpts[i], label: e.target.value };
                    setOptions(newOpts);
                  }}
                  placeholder="Libellé"
                  className="h-7 text-xs flex-1"
                />
                <div className="flex items-center gap-1">
                  <Label className="text-[9px] text-muted-foreground">Poids</Label>
                  <Input
                    type="number"
                    value={opt.weight}
                    onChange={e => {
                      const newOpts = [...options];
                      newOpts[i] = { ...newOpts[i], weight: Number(e.target.value) };
                      setOptions(newOpts);
                    }}
                    className="h-7 text-xs w-14"
                    min={0}
                    max={10}
                  />
                </div>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setOptions(options.filter((_, j) => j !== i))}>
                  <X className="w-3 h-3" />
                </Button>
              </div>
            ))}
            <Button variant="outline" size="sm" className="h-7 text-[10px]" onClick={() => setOptions([...options, { label: "", weight: 0 }])}>
              <Plus className="w-3 h-3 mr-1" /> Ajouter option
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label className="text-[11px]">Catégorie</Label>
          <select value={category} onChange={e => setCategory(e.target.value)} className="w-full h-8 text-xs rounded-md border border-input bg-background px-2">
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div>
          <Label className="text-[11px]">Question parente</Label>
          <select value={parentKey} onChange={e => setParentKey(e.target.value)} className="w-full h-8 text-xs rounded-md border border-input bg-background px-2">
            <option value="">Aucune (racine)</option>
            {parentQuestions.map(q => <option key={q.question_key} value={q.question_key}>{q.question_text}</option>)}
          </select>
        </div>
        <div>
          <Label className="text-[11px]">Afficher si réponse =</Label>
          <Input value={showIfAnswer} onChange={e => setShowIfAnswer(e.target.value)} placeholder="Incendie, Accident" className="h-8 text-xs" />
        </div>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Switch checked={isRequired} onCheckedChange={setIsRequired} />
          <Label className="text-[11px]">Obligatoire</Label>
        </div>
      </div>

      {/* Translations — question text + options per language */}
      <details className="group">
        <summary className="text-[11px] font-medium text-muted-foreground cursor-pointer flex items-center gap-1">
          <Globe className="w-3 h-3" /> Traductions ({langs.filter(l => translations[l.code]?.text).length}/{langs.length} langues)
        </summary>
        <div className="mt-2 space-y-3 pl-4">
          {langs.map(lang => {
            const t = translations[lang.code] || { text: "", options: [] };
            return (
              <div key={lang.code} className="space-y-1.5 border-l-2 border-primary/20 pl-3">
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-[9px] w-8 justify-center shrink-0">{lang.code.toUpperCase()}</Badge>
                  <Input
                    value={t.text || ""}
                    onChange={e => setTranslations({
                      ...translations,
                      [lang.code]: { ...t, text: e.target.value },
                    })}
                    placeholder={`Question en ${lang.label}`}
                    className="h-7 text-xs flex-1"
                  />
                </div>
                {type !== "text" && options.filter(o => o.label.trim()).length > 0 && (
                  <div className="space-y-1 ml-10">
                    <p className="text-[9px] text-muted-foreground">Options traduites :</p>
                    {options.filter(o => o.label.trim()).map((opt, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <span className="text-[8px] text-muted-foreground w-20 truncate" title={opt.label}>
                          {opt.label} →
                        </span>
                        <Input
                          value={t.options?.[i] || ""}
                          onChange={e => {
                            const newOpts = [...(t.options || [])];
                            // Pad array to match index
                            while (newOpts.length <= i) newOpts.push("");
                            newOpts[i] = e.target.value;
                            setTranslations({
                              ...translations,
                              [lang.code]: { ...t, options: newOpts },
                            });
                          }}
                          placeholder={`${opt.label} en ${lang.label}`}
                          className="h-6 text-[10px] flex-1"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </details>

      <div className="flex gap-2 pt-2">
        <Button onClick={handleSave} disabled={saving} size="sm" className="text-xs">
          <Save className="w-3 h-3 mr-1" /> {saving ? "..." : "Enregistrer"}
        </Button>
        <Button variant="ghost" size="sm" className="text-xs" onClick={onCancel}>Annuler</Button>
      </div>
    </div>
  );
}

// ─── Mobile Preview ──────────────────────────────────────────────────────────

const PREVIEW_LANGS = [
  { code: "fr", label: "FR", flag: "🇫🇷" },
  { code: "en", label: "EN", flag: "🇬🇧" },
  { code: "ln", label: "LN", flag: "🇨🇩" },
  { code: "sw", label: "SW", flag: "🇹🇿" },
  { code: "ts", label: "TS", flag: "🇨🇩" },
  { code: "kg", label: "KG", flag: "🇨🇩" },
];

function getLocalizedText(q: SOSQuestion, lang: string): string {
  if (lang === "fr") return q.question_text;
  return q.translations?.[lang]?.text || q.question_text;
}

function getLocalizedOption(q: SOSQuestion, optIndex: number, lang: string): string {
  if (lang === "fr") return q.options[optIndex]?.label || "";
  return q.translations?.[lang]?.options?.[optIndex] || q.options[optIndex]?.label || "";
}

function MobilePreview({ questions }: { questions: SOSQuestion[] }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [previewLang, setPreviewLang] = useState("fr");

  const visibleQuestions = questions.filter(q => {
    if (!q.is_active) return false;
    if (!q.parent_question_key) return true;
    const parentAnswer = answers[q.parent_question_key];
    if (!parentAnswer) return false;
    if (!q.show_if_answer) return true;
    return q.show_if_answer.includes(parentAnswer);
  });

  const totalWeight = Object.entries(answers).reduce((sum, [key, answer]) => {
    const q = questions.find(qq => qq.question_key === key);
    if (!q) return sum;
    const opt = q.options.find(o => o.label === answer);
    return sum + (opt?.weight || 0);
  }, 0);

  return (
    <div className="bg-card border-2 border-primary/20 rounded-2xl p-4 max-w-[280px] mx-auto">
      {/* Language selector */}
      <div className="flex items-center gap-1 mb-3 pb-2 border-b border-border">
        {PREVIEW_LANGS.map(l => (
          <button
            key={l.code}
            onClick={() => setPreviewLang(l.code)}
            className={cn(
              "flex items-center gap-0.5 px-2 py-1 rounded-md text-[9px] font-medium transition-colors",
              previewLang === l.code
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:bg-muted/80"
            )}
          >
            <span>{l.flag}</span> {l.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <Smartphone className="w-4 h-4 text-primary" />
        <span className="text-[11px] font-semibold text-primary">Preview Mobile</span>
        <SOSGravityScore score={totalWeight} size="sm" />
      </div>

      <div className="space-y-3">
        {visibleQuestions.map(q => {
          const qText = getLocalizedText(q, previewLang);
          const hasMissingTranslation = previewLang !== "fr" && !q.translations?.[previewLang]?.text;

          return (
            <div key={q.id} className="space-y-1">
              <p className={cn("text-[10px] font-medium text-foreground", hasMissingTranslation && "italic text-amber-500")}>
                {qText}
                {q.is_required && <span className="text-destructive ml-0.5">*</span>}
                {hasMissingTranslation && <Globe className="w-2.5 h-2.5 inline ml-1 text-amber-500" />}
              </p>

              {q.question_type === "boolean" || q.question_type === "single_choice" ? (
                <div className="flex flex-wrap gap-1">
                  {q.options.map((opt, i) => {
                    const optLabel = getLocalizedOption(q, i, previewLang);
                    return (
                      <button
                        key={i}
                        onClick={() => setAnswers({ ...answers, [q.question_key]: opt.label })}
                        className={cn(
                          "px-2 py-0.5 rounded-full text-[9px] border transition-colors",
                          answers[q.question_key] === opt.label
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted text-muted-foreground border-border hover:border-primary/50"
                        )}
                      >
                        {optLabel}
                      </button>
                    );
                  })}
                </div>
              ) : q.question_type === "text" ? (
                <Input className="h-6 text-[9px]" placeholder={previewLang === "fr" ? "Réponse..." : "Answer..."} />
              ) : null}
            </div>
          );
        })}
      </div>

      {visibleQuestions.length === 0 && (
        <p className="text-[10px] text-muted-foreground text-center py-6">Aucune question active pour ce template</p>
      )}
    </div>
  );
}

// ─── Audit Trail ─────────────────────────────────────────────────────────────

function AuditTrailPanel() {
  const { data: auditEntries = [] } = useSOSQuestionsAudit();

  return (
    <div className="space-y-2 max-h-[300px] overflow-auto">
      {auditEntries.length === 0 && (
        <p className="text-[10px] text-muted-foreground text-center py-4">Aucune modification enregistrée</p>
      )}
      {auditEntries.map(entry => (
        <div key={entry.id} className="bg-muted/50 rounded p-2 text-[10px]">
          <div className="flex items-center justify-between">
            <Badge variant="outline" className="text-[9px]">{entry.action}</Badge>
            <span className="text-muted-foreground">{new Date(entry.changed_at).toLocaleString("fr-FR")}</span>
          </div>
          <p className="text-muted-foreground mt-1">
            Question : {(entry.new_value as any)?.question_text || (entry.old_value as any)?.question_text || "—"}
          </p>
        </div>
      ))}
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export function SOSQuestionsManager() {
  const { data: questions = [], refetch } = useSOSQuestions();
  const [activeTemplate, setActiveTemplate] = useState("default");
  const [editingQuestion, setEditingQuestion] = useState<SOSQuestion | null>(null);
  const [creating, setCreating] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showAudit, setShowAudit] = useState(false);

  const filteredQuestions = useMemo(
    () => questions.filter(q => q.template === activeTemplate).sort((a, b) => a.display_order - b.display_order),
    [questions, activeTemplate]
  );

  const handleToggleActive = async (q: SOSQuestion) => {
    await supabase.from("sos_questions").update({ is_active: !q.is_active } as any).eq("id", q.id);
    refetch();
  };

  const handleDelete = async (q: SOSQuestion) => {
    if (!confirm(`Supprimer "${q.question_text}" ?`)) return;
    await supabase.from("sos_questions").delete().eq("id", q.id);
    toast.success("Question supprimée");
    refetch();
  };

  const handleReorder = async (q: SOSQuestion, direction: "up" | "down") => {
    const idx = filteredQuestions.findIndex(fq => fq.id === q.id);
    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= filteredQuestions.length) return;
    const other = filteredQuestions[swapIdx];
    await Promise.all([
      supabase.from("sos_questions").update({ display_order: other.display_order } as any).eq("id", q.id),
      supabase.from("sos_questions").update({ display_order: q.display_order } as any).eq("id", other.id),
    ]);
    refetch();
  };

  return (
    <div className="h-full flex flex-col p-4 space-y-4 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-primary" />
            Configuration Questionnaire SOS
          </h2>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Configurez les questions affichées aux citoyens lors d'un appel d'urgence. Les modifications sont appliquées en temps réel.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={showAudit ? "secondary" : "ghost"} size="sm" className="text-[10px] h-7" onClick={() => { setShowAudit(!showAudit); setShowPreview(false); }}>
            <History className="w-3 h-3 mr-1" /> Historique
          </Button>
          <Button variant={showPreview ? "secondary" : "ghost"} size="sm" className="text-[10px] h-7" onClick={() => { setShowPreview(!showPreview); setShowAudit(false); }}>
            <Smartphone className="w-3 h-3 mr-1" /> Preview
          </Button>
          <Button size="sm" className="text-[10px] h-7" onClick={() => { setCreating(true); setEditingQuestion(null); }}>
            <Plus className="w-3 h-3 mr-1" /> Nouvelle question
          </Button>
        </div>
      </div>

      {/* Template tabs */}
      <Tabs value={activeTemplate} onValueChange={setActiveTemplate}>
        <TabsList className="h-8">
          {TEMPLATES.map(t => (
            <TabsTrigger key={t.key} value={t.key} className="text-[10px] h-6 px-3">
              {t.label}
              <Badge variant="outline" className="ml-1 text-[8px] px-1 h-4">
                {questions.filter(q => q.template === t.key).length}
              </Badge>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex gap-4 flex-1 min-h-0">
        {/* Questions table */}
        <div className={cn("flex-1 overflow-auto", (showPreview || showAudit) && "max-w-[60%]")}>
          {(creating || editingQuestion) && (
            <QuestionForm
              question={editingQuestion}
              allQuestions={questions}
              template={activeTemplate}
              onSave={() => { setCreating(false); setEditingQuestion(null); refetch(); }}
              onCancel={() => { setCreating(false); setEditingQuestion(null); }}
            />
          )}

          {!creating && !editingQuestion && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 text-[9px]">#</TableHead>
                  <TableHead className="text-[9px]">Question</TableHead>
                  <TableHead className="text-[9px] w-20">Type</TableHead>
                  <TableHead className="text-[9px] w-16">Options</TableHead>
                  <TableHead className="text-[9px] w-20">Condition</TableHead>
                  <TableHead className="text-[9px] w-16">Statut</TableHead>
                  <TableHead className="text-[9px] w-28">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredQuestions.map((q, idx) => (
                  <TableRow key={q.id} className={cn(!q.is_active && "opacity-50")}>
                    <TableCell className="text-[10px] text-muted-foreground">
                      <div className="flex flex-col items-center gap-0.5">
                        <button onClick={() => handleReorder(q, "up")} disabled={idx === 0} className="hover:text-primary disabled:opacity-20">
                          <ChevronUp className="w-3 h-3" />
                        </button>
                        <span>{q.display_order}</span>
                        <button onClick={() => handleReorder(q, "down")} disabled={idx === filteredQuestions.length - 1} className="hover:text-primary disabled:opacity-20">
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div>
                        <p className="text-[11px] font-medium text-foreground">{q.question_text}</p>
                        <p className="text-[9px] text-muted-foreground font-mono">{q.question_key}</p>
                        {q.is_required && <Badge variant="destructive" className="text-[8px] h-3 mt-0.5">Obligatoire</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-[8px]">
                        {QUESTION_TYPES.find(t => t.value === q.question_type)?.label || q.question_type}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-[10px] text-muted-foreground">
                      {q.options.length > 0 ? `${q.options.length} opts` : "—"}
                    </TableCell>
                    <TableCell>
                      {q.parent_question_key ? (
                        <div className="text-[9px]">
                          <ArrowRight className="w-3 h-3 inline text-primary mr-0.5" />
                          <span className="text-muted-foreground">{q.parent_question_key}</span>
                          {q.show_if_answer && (
                            <p className="text-[8px] text-primary">{q.show_if_answer.join(", ")}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[9px] text-muted-foreground">Racine</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <button onClick={() => handleToggleActive(q)} className="flex items-center gap-1">
                        {q.is_active ? (
                          <Badge className="text-[8px] bg-emerald-500/10 text-emerald-500 border-emerald-500/30">
                            <Eye className="w-2.5 h-2.5 mr-0.5" /> Actif
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[8px]">
                            <EyeOff className="w-2.5 h-2.5 mr-0.5" /> Inactif
                          </Badge>
                        )}
                      </button>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => { setEditingQuestion(q); setCreating(false); }}>
                          <Pencil className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:text-destructive" onClick={() => handleDelete(q)}>
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {filteredQuestions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-[11px] text-muted-foreground py-8">
                      Aucune question pour le template "{TEMPLATES.find(t => t.key === activeTemplate)?.label}".
                      <br />
                      <Button variant="link" size="sm" className="text-[10px] mt-1" onClick={() => setCreating(true)}>
                        Créer la première question
                      </Button>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </div>

        {/* Side panel: preview or audit */}
        {showPreview && (
          <div className="w-[300px] flex-shrink-0">
            <MobilePreview questions={filteredQuestions} />
          </div>
        )}
        {showAudit && (
          <div className="w-[300px] flex-shrink-0">
            <h3 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1">
              <History className="w-3 h-3 text-primary" /> Historique des modifications
            </h3>
            <AuditTrailPanel />
          </div>
        )}
      </div>
    </div>
  );
}
