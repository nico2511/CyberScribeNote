# Cerveau Scribe — skills combinables

Scribe (le pixel, `scribeBuddy.ts`) est le cerveau **visible**, hors du menu IA ▾ : tips, raccourcis, plans. Le **routeur** (`src/lib/ai/skillRouter.ts`) est le moteur : une consigne libre devient un plan de 1 à N skills, dans l’ordre, avec une confiance et un pourquoi.

Le menu IA ▾ reste le geste unitaire (résumer, reformuler, corriger, traduire). Il n’énumère pas le catalogue. Le cerveau sert à **enchaîner** un flux de note.

Tout reste offline-first. Ollama est local. Aucune API cloud.

## Vague 3 — affinages

| Affinage | Effet |
| --- | --- |
| Plan Enchaîner | Exécution **séquentielle** des skills du plan + **Tout appliquer** si plusieurs propositions |
| Sélection multiple | **Désambiguïsation** : choix de l’occurrence avec extrait avant l’action IA |
| Typo auto | **Patchs ciblés** dans la note ouverte (pas de réécriture globale) |
| Recherche `Ctrl+T` | **Demander à Scribe sur le vault** — synthèse sur les notes trouvées, Compagnon onglet Propositions |

## Parcours interface (vagues UX 1–2)

| Raccourci / geste | Effet |
| --- | --- |
| `Ctrl+K` | Palette Scribe unique : 19 skills en 4 intentions, Cerveau, prompt libre |
| `Ctrl+.` | Mode focus (panneaux latéraux masqués) |
| `Ctrl+T` | Recherche rapide clavier, notes récentes, bascule Texte / Sémantique RAG, **Demander à Scribe** sur les résultats (`Ctrl+Entrée`) |
| `Ctrl+clic` sur `[[wikilien]]` | Ouvre la note ou en crée une |
| `[[` dans l’éditeur | Autocomplétion des titres du vault |
| Sélection de texte | Barre flottante : Reformuler, Corriger, Raccourcir, ✦ Demander…, B/I/Lien |

**Panneau Compagnon** (latéral, ancré, redimensionnable) :

- Onglets **Propositions** (avec sources RAG), **Contexte** (notes proches, rétroliens), **Historique IA**
- Trois favoris + entrée « Tous les skills »
- Préférences du panneau dans **Réglages** (`Ctrl+,`)

**Propositions IA** : bouton **Ajuster…** (jusqu’à 2 tours ancrés sur la même suggestion), menu **Appliquer ▾** (Remplacer, Au curseur, En fin de note, Nouvelle note liée avec wikilien retour), rebasage par paragraphe, streaming avec **Annuler**.

**Pastille IA** (barre haute, barre d’action, en-tête Compagnon) : `modèle · ctx Nk · état` — le `num_ctx` effectif vient du modèle Ollama actif ; la troncature avant envoi suit cette fenêtre (marge réservée pour consignes et réponse).

**Import MarkItDown** : choix du dossier de destination + actions rapides après import. **Voix** : « Scribe, … » respecte la sélection quand elle existe.

## Thèmes

Chaque skill du catalogue TypeScript porte un `theme`. Le `group` (`shape` | `write` | `connect`) range les boutons du menu court.

## Catalogue ≠ menu

Le catalogue (`NOTE_SKILLS`, 19 skills) reste complet pour le routeur, la voix, Enchaîner et les tips Scribe. Chaque skill porte un `llmMode` (`transform`, `derive`, `format`, `generate`) qui oriente le prompt Ollama envoyé via `/api/chat` (contenu utilisateur dans `<note>`, contexte RAG optionnel dans `<contexte_rag>`).

Le panneau « Skills rapides » n’affiche que les skills `inMenu` (neuf) : Structurer, Sommaire, Template, Lien, Points clés, Brief, Tags, Liées, [[Liens]]. Une ligne sous les boutons : les autres passent par le prompt ou Enchaîner.

Hors boutons, toujours joignables par consigne, voix, plan ou tip : Plan, Indexer dossier, Actions, Questions, Décisions, Clarifier, Raccourcir, Titre, Relire, Sources.

| Thème | Rôle | Skills |
| --- | --- | --- |
| `prise-de-notes` | Démarrer une note | Template |
| `analyse` | Extraire | Points clés, Actions, Questions, Décisions |
| `ecriture` | Rédiger | Brief, Clarifier, Raccourcir |
| `construction` | Bâtir la forme | Plan, Sommaire, Titre |
| `amelioration` | Réparer sans changer le fond | Structurer, Relire |
| `documents` | Source externe ou dossier | Lien, Indexer dossier, Sources |
| `connexion` | Classer et relier le vault | Tags, Liées, [[Liens]] |

« Lien » va chercher une page. « Sources » liste seulement les URL déjà écrites, sans réseau. « Brief » reste le résumé court ; Clarifier et Raccourcir réécrivent les mêmes faits.

## Combinabilité

`routeSkillsFromIntent(input)` lit :

- le texte libre ou le transcript ;
- un extrait de note optionnel (utilisé seulement si la consigne est vide ou vague) ;
- des drapeaux : `hasSelection`, `hasUrl`, `hasRelated`, `docImported`.

Retour : `SkillRoutePlan` ou `null`.

| Champ | Sens |
| --- | --- |
| `skills` | `SkillId[]` dans l’ordre d’exécution (v1 : 4 max) |
| `themes` | thèmes distincts, dans le même ordre |
| `confidence` | 0–1 |
| `why` | phrase française |
| `source` | `"rules"` ou `"llm"` |
| `steps` | détail par skill (`RoutedSkill` : id, thème, confiance, pourquoi) |

Exemples de règles :

- « analyse ce CR » → Points clés, Brief, Tags.
- « analyse ce CR et les décisions » → Points clés, Décisions, Brief, Tags.
- « analyse les actions de ce CR » → Points clés, Actions, Brief, Tags.
- « clarifie et raccourcis » → Clarifier, puis Raccourcir.
- « construis cette note et ajoute des tags » → Plan, Sommaire, Tags.
- « relie cette note » → Liées, puis Wikiliens.
- document importé → Structurer, Points clés, Tags. S'il contient déjà une URL : Structurer, Sources, Points clés, Tags.
- commande courte (`sommaire`, `relis`, `sources`, ≤ 4 mots) → un seul skill, comme `matchSkillFromText`. « Scribe, corrige » reste la commande IA corriger ; Relire se lance par « relis », « orthographe » ou le menu.

`combineSkillPlan(plan)` décrit le plan pour l’UI : « Je lance Points clés, Brief puis Tags. »

Le texte long n’est plus bloqué par le plafond de 4 mots de `matchSkillFromText`. Ce plafond reste en place pour la commande vocale unitaire. La voix n’appelle le routeur que si la phrase **s’ouvre** comme une commande (« analyse… », « fais un sommaire… »), pour laisser passer la dictée.

## Format skill (Markdown, plus tard)

v1 garde le catalogue TypeScript (`NOTE_SKILLS`). Le format cible, pour un bundle ou le vault, est un fichier `.md` :

```markdown
---
id: keypoints
label: Points clés
theme: analyse
group: write
needsLlm: true
applyMode: append
voice: "points cles|keypoints|checklist"
---

Extrais de CETTE note uniquement :
1) ## Points clés — puces déjà présentes
2) ## Tâches — checklist des actions déjà mentionnées
```

Le corps devient `llmInstruction`. Un chargeur futur fusionne par `id` :

1. vault `.scribe/skills/*.md` (prioritaire) ;
2. skills bundlées avec l’app ;
3. catalogue TypeScript, filet de sécurité.

Même `SkillId`, mêmes thèmes, même plan. v1 ne lit pas encore ces fichiers.

## Secours si Ollama est arrêté

1. Le **routeur** reste **déterministe** (`source: "rules"`). Ce n’est pas une skill : il choisit le plan, il ne rédige pas, il ne contacte pas Ollama.
2. Crochet optionnel `classify` (synchrone). S’il lance, renvoie `null`, ou une confiance plus basse, le plan règles reste.
3. **Chaque skill du catalogue passe par Ollama** pour rédiger (`needsLlm: true`, appel IPC puis `/api/chat` côté Rust). Indexer un dossier et les notes liées peuvent encore lire le vault ou le RAG en local, uniquement pour *collecter* le contexte injecté dans le prompt.
4. Si Ollama est coupé : `ensureOllamaRunning`, puis les réglages. Aucune skill n’écrit une suggestion « comme l’IA » avec un filet local. L’échec est explicite, en français. La pastille affiche **Hors ligne**.
5. Scribe propose encore un tip sans routeur texte : note vide, fence ouverte, lien seul, ou note longue sans brief ni tags (plan d’analyse). Le tip n’écrit rien.

Lancer un plan ouvre le compagnon et enchaîne les skills. Chacune reste une **suggestion** à appliquer ou ignorer, sauf Indexer dossier qui enregistre `sommaire.md` uniquement avec le texte renvoyé par Ollama. Rien n’est écrit dans la note tout seul.

Il n’y a plus de promesse « skill locale, zéro hallucination » pour le catalogue. Les helpers (`extractUrls`, `repairLocalMarkdown`, etc.) restent des briques internes. La commande vocale « Scribe, corrige » n’est pas la skill Relire : c’est l’action IA corriger.

## Hors sujet

- Pas d’API cloud, pas de nouveau fournisseur de modèle.
- Pas de remplacement de l’éditeur TipTap.
- Pas d’exécution silencieuse d’un pipeline LLM sans clic ou commande explicite.
- Pas de skills Markdown chargées dans cette version.

Détail produit : [CyberScribe_Notes_Plan.md](CyberScribe_Notes_Plan.md), phase 2.