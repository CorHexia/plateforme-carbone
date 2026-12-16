import type { ReactElement } from 'react';
import { AvatarGroup, Box, Stack, Tooltip, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { PartnerLogo, type PartnerLike } from '../partners/PartnerLogo';
import { ProducerAvatar } from '../producers/ProducerAvatar';

export type Bubble = {
    key: string;
    label: string;
    /** Draws the picture at a given size. */
    avatar: (size: number) => ReactElement;
    to?: string;
};

/**
 * One entity: its picture and its name. Several: their pictures overlapping,
 * the rest as "+n", each name on hover (the list of who takes part in a
 * project, at a glance).
 */
export const Bubbles = ({
    items,
    max = 4,
    size = 30,
    alone = 'name',
    linked = true,
}: {
    items: Bubble[];
    max?: number;
    size?: number;
    alone?: 'name' | 'bubble';
    /** False inside something already clickable (a card): no link within a link. */
    linked?: boolean;
}) => {
    if (items.length === 0) {
        return (
            <Typography variant="body2" color="text.disabled" component="span">
                —
            </Typography>
        );
    }
    if (items.length === 1 && alone === 'name') {
        const [item] = items;
        const content = (
            <Stack direction="row" alignItems="center" gap={1} sx={{ minWidth: 0 }}>
                {item.avatar(size)}
                <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 0 }} noWrap>
                    {item.label}
                </Typography>
            </Stack>
        );
        return item.to && linked ? (
            <Box component={Link} to={item.to} onClick={(event) => event.stopPropagation()} sx={{ color: 'inherit', textDecoration: 'none', minWidth: 0 }}>
                {content}
            </Box>
        ) : (
            content
        );
    }
    return (
        <AvatarGroup
            max={max}
            sx={{
                // The group lays its avatars out in reverse: flex-end puts them on the left.
                justifyContent: 'flex-end',
                width: 'fit-content',
                '& .MuiAvatar-root': { width: size, height: size, fontSize: size * 0.36, fontWeight: 800, borderWidth: 2 },
            }}
        >
            {items.map((item) => (
                <Tooltip key={item.key} title={item.label} arrow>
                    {item.avatar(size)}
                </Tooltip>
            ))}
        </AvatarGroup>
    );
};

type ProducerLike = { id: string; organization_id: string; display_name: string; avatar_path: string | null };

export const producerBubbles = (producers: (ProducerLike | null | undefined)[]): Bubble[] =>
    producers
        .filter((producer): producer is ProducerLike => Boolean(producer))
        .map((producer) => ({
            key: producer.id,
            label: producer.display_name,
            avatar: (size: number) => <ProducerAvatar producer={producer as never} size={size} />,
            to: `/producers/${producer.id}/show`,
        }));

export const partnerBubbles = (partners: (PartnerLike | null | undefined)[]): Bubble[] =>
    partners
        .filter((partner): partner is PartnerLike => Boolean(partner))
        .map((partner) => ({
            key: String(partner.id),
            label: partner.name,
            avatar: (size: number) => <PartnerLogo partner={partner} size={size} />,
            to: `/partners/${partner.id}/show`,
        }));
