import { deviceInfo } from '../../lib/deep-device';
import type { DeepRegion } from '../../../../shared/deep-shrine';

export function FloodWheel({ spent, region }: { spent: boolean; region?: DeepRegion }) {
    return <span className="hg-flood-wheel" data-spent={spent} data-device={region} aria-hidden="true">
        <img draggable={false} alt="" src={region ? '/underground/device-' + region + '-v1.webp' : '/underground/sluice-v1.webp'} />
        <small>{region ? spent ? 'Spent' : deviceInfo[region][0] : spent ? 'Open' : 'Floodgate'}</small>
    </span>;
}
