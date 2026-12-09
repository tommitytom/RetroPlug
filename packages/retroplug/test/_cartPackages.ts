// The ids of the cart packages, read from the inventory the cart-tests guard holds (scripts/cart-tests.json), so a
// shell test that checks a whole registry can exclude the carts' contributions without spelling a cart's name, and
// checks every other package, including one added later.
import cartTests from "../scripts/cart-tests.json";

export const CART_PACKAGES: ReadonlySet<string> = new Set(Object.keys(cartTests.carts));

/** Whether `pkg` is not a cart: the registry entries the shell's own checks cover. */
export const isNotCart = (pkg: string): boolean => !CART_PACKAGES.has(pkg);
