import { useCarriedRide } from './use-carried-ride';
import { merchantCartRide } from './use-merchant-run';
import { useMessengerEscortRide } from './use-sealed-messenger';
import type { MerchantRunView } from '../../../shared/merchant-run';

/**
 * Who the player goes along with on the world map. The merchant's cart carries
 * its riders and a courier leads their escort: when either moves on, a player
 * still where it left goes with it.
 */
export function useEventRides(playerName: string, merchantRun: MerchantRunView | null, sector: number, held: boolean, fighting: () => boolean, travel: (sector: number) => void) {
    useCarriedRide(merchantRun, merchantCartRide(merchantRun, sector), held, fighting, travel);
    useMessengerEscortRide(playerName, sector, held, fighting, travel);
}
