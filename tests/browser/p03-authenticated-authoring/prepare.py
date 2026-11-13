"""Read the established Next/Supabase target; no infrastructure or remote mutations."""
import argparse
import json
from pathlib import Path

DEFAULT = Path(__file__).resolve().parents[3].parent / "coach-house-platform-particle-system-20261009/.tmp/ch-hosted-staging-20261103"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--receipt-directory", type=Path, default=DEFAULT)
args = parser.parse_args()
verification_path = Path(__file__).resolve().parents[3] / ".tmp/p03-document-collaboration/verification.json"
verification = json.loads(verification_path.read_text()).get("stagingAcceptancePreparation", {}) if verification_path.exists() else {}
pointer = json.loads((args.receipt_directory / "app-pointer.json").read_text())
values = json.loads((args.receipt_directory / "app-env.json").read_text())
assert pointer["projectRef"] == "zsgpmivauqfsnrqbrgqb"
assert values["NEXT_PUBLIC_SUPABASE_URL"] == "https://zsgpmivauqfsnrqbrgqb.supabase.co"
print(json.dumps({
    "documentedProject": pointer["projectRef"], "documentedName": "coach-house-staging",
    "documentedAppRoot": pointer["root"], "documentedAppPort": pointer["port"],
    "manualAuthoringMigrationsRequired": verification.get("minimalMigrations"),
    "existingSyntheticLoginVerified": verification.get("existingSyntheticIdentityReuse", {}).get("loginUsable", False),
    "historicalAiEnabled": values.get("WORKSPACE_AI_ENABLED") == "true",
    "inventoryOnly": True,
    "requirements": ["Use only P10-approved isolated synthetic staging records; preserve prior data.",
                     "Coordinate runtime ownership before launching localhost:3153.",
                     "Do not reuse historical AI enablement or provider credentials.",
                     "No Docker or replacement infrastructure."],
}, indent=2))
