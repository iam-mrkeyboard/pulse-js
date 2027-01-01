import Inline from "./components/Inline.soku";
import { user, login } from "./state/state.soku";
import Plain from "./components/Plain.soku";
Inline({ label: "a" });
Plain({ a: 1 });
login({ id: 1, name: user?.name ?? "" });
