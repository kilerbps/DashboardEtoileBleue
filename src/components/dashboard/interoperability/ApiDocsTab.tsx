import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { Copy, Download, Shield, Globe, Code, FileJson, Terminal } from "lucide-react";

const BASE_URL = `https://${import.meta.env.VITE_SUPABASE_PROJECT_ID || "npucuhlvoalcbwdfedae"}.supabase.co/functions/v1/api-gateway`;

const ENDPOINTS = [
  { path: "/health", method: "GET", auth: false, desc: "Vérifier l'état du service" },
  { path: "/catalog", method: "GET", auth: true, desc: "Catalogue des catégories de données accessibles" },
  { path: "/data/{category}", method: "GET", auth: true, desc: "Données paginées d'une catégorie" },
  { path: "/data/{category}/stats", method: "GET", auth: true, desc: "Statistiques agrégées d'une catégorie" },
];

const QUERY_PARAMS = [
  { name: "page", type: "integer", default: "1", desc: "Numéro de page" },
  { name: "limit", type: "integer", default: "100", desc: "Résultats par page (max 1000)" },
  { name: "commune", type: "string", default: "—", desc: "Filtrer par commune" },
  { name: "status", type: "string", default: "—", desc: "Filtrer par statut" },
  { name: "type", type: "string", default: "—", desc: "Filtrer par type" },
  { name: "priority", type: "string", default: "—", desc: "Filtrer par priorité" },
  { name: "from", type: "ISO 8601", default: "—", desc: "Date de début (created_at ≥)" },
  { name: "to", type: "ISO 8601", default: "—", desc: "Date de fin (created_at ≤)" },
  { name: "group_by", type: "string", default: "—", desc: "Grouper les stats (commune, type, priority, status, month)" },
];

const CATEGORIES = [
  "incidents", "call_history", "call_queue", "dispatches", "units",
  "health_structures", "signalements", "active_rescuers", "field_reports",
  "sos_responses", "call_recordings", "call_transcriptions", "commune_health_data", "personnel",
];

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text);
  toast.success("Copié dans le presse-papier");
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  return (
    <div className="relative group">
      <Button
        size="sm"
        variant="ghost"
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={() => copyToClipboard(code)}
      >
        <Copy className="w-3.5 h-3.5" />
      </Button>
      <pre className="bg-muted rounded-md p-4 overflow-x-auto text-xs font-mono leading-relaxed">
        <code>{code}</code>
      </pre>
      <Badge variant="outline" className="absolute bottom-2 right-2 text-[10px]">{language}</Badge>
    </div>
  );
}

const snippets: Record<string, string> = {
  curl: `curl -X GET \\
  '${BASE_URL}/data/incidents?limit=5' \\
  -H 'X-API-Key: YOUR_API_KEY'`,

  javascript: `const BASE_URL = "${BASE_URL}";
const API_KEY = "YOUR_API_KEY";

const response = await fetch(\`\${BASE_URL}/data/incidents?limit=5\`, {
  headers: { "X-API-Key": API_KEY }
});
const data = await response.json();
console.log(data);`,

  python: `import requests

BASE_URL = "${BASE_URL}"
headers = {"X-API-Key": "YOUR_API_KEY"}

response = requests.get(f"{BASE_URL}/data/incidents?limit=5", headers=headers)
print(response.json())`,

  php: `<?php
$ch = curl_init();
curl_setopt($ch, CURLOPT_URL, "${BASE_URL}/data/incidents?limit=5");
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_HTTPHEADER, [
    "X-API-Key: YOUR_API_KEY"
]);
$response = curl_exec($ch);
curl_close($ch);
echo $response;`,

  csharp: `using var client = new HttpClient();
client.DefaultRequestHeaders.Add("X-API-Key", "YOUR_API_KEY");

var response = await client.GetAsync(
    "${BASE_URL}/data/incidents?limit=5");
var json = await response.Content.ReadAsStringAsync();
Console.WriteLine(json);`,

  java: `URL url = new URL("${BASE_URL}/data/incidents?limit=5");
HttpURLConnection conn = (HttpURLConnection) url.openConnection();
conn.setRequestMethod("GET");
conn.setRequestProperty("X-API-Key", "YOUR_API_KEY");

BufferedReader in = new BufferedReader(
    new InputStreamReader(conn.getInputStream()));
String line;
StringBuilder response = new StringBuilder();
while ((line = in.readLine()) != null) response.append(line);
in.close();
System.out.println(response.toString());`,

  dart: `import 'package:http/http.dart' as http;

final response = await http.get(
  Uri.parse('${BASE_URL}/data/incidents?limit=5'),
  headers: {'X-API-Key': 'YOUR_API_KEY'},
);
print(response.body);`,
};

function generatePostmanCollection(): string {
  const collection = {
    info: {
      name: "Étoile Bleue — API Gateway",
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
      description: "Collection complète pour l'API d'interopérabilité Étoile Bleue SAMU RDC",
    },
    variable: [
      { key: "base_url", value: BASE_URL, type: "string" },
      { key: "api_key", value: "YOUR_API_KEY", type: "string" },
    ],
    item: [
      {
        name: "Health Check",
        request: {
          method: "GET",
          url: { raw: "{{base_url}}/health", host: ["{{base_url}}"], path: ["health"] },
        },
      },
      {
        name: "Catalogue des données",
        request: {
          method: "GET",
          url: { raw: "{{base_url}}/catalog", host: ["{{base_url}}"], path: ["catalog"] },
          header: [{ key: "X-API-Key", value: "{{api_key}}" }],
        },
      },
      ...CATEGORIES.map((cat) => ({
        name: `Données — ${cat}`,
        request: {
          method: "GET",
          url: {
            raw: `{{base_url}}/data/${cat}?page=1&limit=10`,
            host: ["{{base_url}}"],
            path: ["data", cat],
            query: [
              { key: "page", value: "1" },
              { key: "limit", value: "10" },
            ],
          },
          header: [{ key: "X-API-Key", value: "{{api_key}}" }],
        },
      })),
      ...CATEGORIES.map((cat) => ({
        name: `Stats — ${cat}`,
        request: {
          method: "GET",
          url: {
            raw: `{{base_url}}/data/${cat}/stats?group_by=status`,
            host: ["{{base_url}}"],
            path: ["data", cat, "stats"],
            query: [{ key: "group_by", value: "status" }],
          },
          header: [{ key: "X-API-Key", value: "{{api_key}}" }],
        },
      })),
    ],
  };
  return JSON.stringify(collection, null, 2);
}

function downloadPostmanCollection() {
  const json = generatePostmanCollection();
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "Etoile_Bleue_API.postman_collection.json";
  a.click();
  URL.revokeObjectURL(url);
  toast.success("Collection Postman téléchargée");
}

export function ApiDocsTab() {
  const [snippetTab, setSnippetTab] = useState("curl");

  return (
    <div className="space-y-6">
      {/* Section 1: Auth */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Shield className="w-4 h-4 text-primary" />
            Authentification & Base URL
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <p className="text-xs text-muted-foreground mb-1">Base URL</p>
            <div className="flex items-center gap-2">
              <code className="bg-muted px-3 py-1.5 rounded text-xs font-mono flex-1 overflow-x-auto">
                {BASE_URL}
              </code>
              <Button size="sm" variant="outline" onClick={() => copyToClipboard(BASE_URL)}>
                <Copy className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1">Header d'authentification requis</p>
            <code className="bg-muted px-3 py-1.5 rounded text-xs font-mono block">
              X-API-Key: votre_clé_api
            </code>
          </div>
          <div className="bg-muted/50 rounded-md p-3 text-xs text-muted-foreground space-y-1">
            <p className="font-medium text-foreground">Procédure :</p>
            <ol className="list-decimal list-inside space-y-0.5">
              <li>Créez un <strong>Partenaire</strong> dans l'onglet Partenaires</li>
              <li>Générez une <strong>Clé API</strong> dans l'onglet Clés API</li>
              <li>Copiez la clé affichée (elle ne sera plus visible ensuite)</li>
              <li>Ajoutez-la dans le header <code>X-API-Key</code> de vos requêtes</li>
            </ol>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Endpoints */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Globe className="w-4 h-4 text-primary" />
            Endpoints disponibles
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Endpoint</TableHead>
                <TableHead>Méthode</TableHead>
                <TableHead>Auth</TableHead>
                <TableHead>Description</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ENDPOINTS.map((ep) => (
                <TableRow key={ep.path}>
                  <TableCell className="font-mono text-xs">{ep.path}</TableCell>
                  <TableCell><Badge variant="outline" className="text-xs">{ep.method}</Badge></TableCell>
                  <TableCell>{ep.auth ? <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30 text-xs">Clé requise</Badge> : <Badge variant="secondary" className="text-xs">Public</Badge>}</TableCell>
                  <TableCell className="text-xs">{ep.desc}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div>
            <p className="text-xs font-medium mb-2">Catégories disponibles pour <code>/data/&#123;category&#125;</code></p>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => (
                <Badge key={c} variant="outline" className="text-xs font-mono">{c}</Badge>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium mb-2">Paramètres query</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Paramètre</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Défaut</TableHead>
                  <TableHead>Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {QUERY_PARAMS.map((p) => (
                  <TableRow key={p.name}>
                    <TableCell className="font-mono text-xs">{p.name}</TableCell>
                    <TableCell className="text-xs">{p.type}</TableCell>
                    <TableCell className="text-xs">{p.default}</TableCell>
                    <TableCell className="text-xs">{p.desc}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Code Snippets */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Code className="w-4 h-4 text-primary" />
            Codes d'intégration
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs value={snippetTab} onValueChange={setSnippetTab}>
            <TabsList className="flex flex-wrap h-auto gap-1">
              <TabsTrigger value="curl" className="text-xs"><Terminal className="w-3 h-3 mr-1" />cURL</TabsTrigger>
              <TabsTrigger value="javascript" className="text-xs">JavaScript</TabsTrigger>
              <TabsTrigger value="python" className="text-xs">Python</TabsTrigger>
              <TabsTrigger value="php" className="text-xs">PHP</TabsTrigger>
              <TabsTrigger value="csharp" className="text-xs">C#</TabsTrigger>
              <TabsTrigger value="java" className="text-xs">Java</TabsTrigger>
              <TabsTrigger value="dart" className="text-xs">Flutter</TabsTrigger>
            </TabsList>
            {Object.entries(snippets).map(([lang, code]) => (
              <TabsContent key={lang} value={lang} className="mt-3">
                <CodeBlock code={code} language={lang} />
              </TabsContent>
            ))}
          </Tabs>
        </CardContent>
      </Card>

      {/* Section 4: Postman */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileJson className="w-4 h-4 text-primary" />
            Collection Postman
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Téléchargez la collection Postman pré-configurée avec tous les endpoints et variables.
            Importez-la dans Postman, puis remplacez la variable <code>api_key</code> par votre clé.
          </p>
          <Button onClick={downloadPostmanCollection} variant="outline">
            <Download className="w-4 h-4 mr-2" />
            Télécharger la Collection Postman
          </Button>
        </CardContent>
      </Card>

      {/* Section 5: Response Format */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <FileJson className="w-4 h-4 text-primary" />
            Format des réponses
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">Toutes les réponses sont au format JSON.</p>
          <CodeBlock
            language="json"
            code={`// Réponse données paginées
{
  "data": [ ... ],
  "pagination": {
    "page": 1,
    "limit": 100,
    "total": 542,
    "pages": 6
  }
}

// Réponse statistiques
{
  "data": {
    "total_records": 542,
    "period": { "from": "2026-01-01", "to": "now" },
    "commune": "all",
    "breakdown": { "new": 120, "in_progress": 85, "resolved": 337 },
    "group_by": "status"
  }
}

// Erreur
{
  "error": "Access denied: scope 'incidents:read' not granted"
}`}
          />

          <div className="bg-muted/50 rounded-md p-3 text-xs space-y-1">
            <p className="font-medium text-foreground">Codes HTTP</p>
            <ul className="space-y-0.5 text-muted-foreground">
              <li><Badge variant="outline" className="text-xs mr-1">200</Badge> Succès</li>
              <li><Badge variant="outline" className="text-xs mr-1">401</Badge> Clé manquante ou invalide</li>
              <li><Badge variant="outline" className="text-xs mr-1">403</Badge> Clé expirée, désactivée, ou scope insuffisant</li>
              <li><Badge variant="outline" className="text-xs mr-1">404</Badge> Endpoint ou catégorie introuvable</li>
              <li><Badge variant="outline" className="text-xs mr-1">429</Badge> Limite de requêtes atteinte</li>
              <li><Badge variant="outline" className="text-xs mr-1">500</Badge> Erreur interne</li>
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
