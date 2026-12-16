import { useState } from "react";
import { useCookingState } from "@/hooks/useCookingState";
import RecipeJournal from "./RecipeJournal";
import AIRecipeProcessor from "./AIRecipeProcessor";
import MealPlanner from "./MealPlanner";

type CookingTab = "journal" | "ai" | "planner";

export default function CookingView() {
  const [activeTab, setActiveTab] = useState<CookingTab>("journal");
  const cooking = useCookingState();

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold tracking-tight">Cooking</h2>
        <div className="flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
          {(["journal", "planner"] as const).map(id => <button key={id} onClick={() => setActiveTab(id)}
            aria-pressed={activeTab === id} className="rounded-lg px-3 py-2 text-sm font-medium aria-pressed:bg-purple-500/20 aria-pressed:text-purple-300">
            {id === "journal" ? "Recipes" : "Meal plan"}
          </button>)}
          <details className="relative">
            <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm">{activeTab === "ai" ? "Recipe tools" : "More"}</summary>
            <button className="absolute right-0 z-30 mt-2 w-44 rounded-xl border border-white/10 bg-card p-3 text-left text-sm shadow-lg"
              onClick={e => { e.currentTarget.closest("details")?.removeAttribute("open"); setActiveTab("ai"); }}>AI recipe tools</button>
          </details>
        </div>
      </header>
      {/* Tab content. All panels stay mounted to preserve state */}
      <div className={activeTab === "journal" ? "" : "hidden"}>
        <RecipeJournal
          recipes={cooking.recipes}
          onSave={async (r) => { await cooking.saveRecipe(r); }}
          onDelete={cooking.deleteRecipe}
          onSaveBoxes={cooking.saveBoxes}
        />
      </div>
      <div className={activeTab === "ai" ? "" : "hidden"}>
        <AIRecipeProcessor
          recipes={cooking.recipes}
          onSaveRecipe={cooking.saveRecipe}
          ingredientCosts={cooking.ingredientCosts}
          onSaveIngredientCost={cooking.saveIngredientCost}
          onDeleteIngredientCost={cooking.deleteIngredientCost}
        />
      </div>
      <div className={activeTab === "planner" ? "" : "hidden"}>
        <MealPlanner
          planEntries={cooking.planEntries}
          recipes={cooking.recipes}
          onSave={cooking.savePlanEntry}
          onDelete={cooking.deletePlanEntry}
        />
      </div>
    </div>
  );
}
