// Adapted from Vengence UI's animated-number registry component for this Vite app.
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

export function AnimatedNumber({ value, className = '' }: { value: number; className?: string }) {
    const digits = Math.max(0, Math.floor(value)).toString().split('');
    return (
        <span className={`inline-flex tabular-nums ${className}`} aria-label={String(value)}>
            {digits.map((digit, index) => <RollingDigit key={`${digits.length}-${index}`} value={digit} />)}
        </span>
    );
}

function RollingDigit({ value }: { value: string }) {
    const [height, setHeight] = useState<number | null>(null);
    const containerRef = useRef<HTMLSpanElement>(null);
    const previous = useRef(value);
    const reduceMotion = useReducedMotion();
    const currentValue = Number.parseInt(value, 10);
    const previousValue = Number.parseInt(previous.current, 10);
    const direction = currentValue >= previousValue ? 1 : -1;

    useEffect(() => {
        if (containerRef.current) setHeight(containerRef.current.getBoundingClientRect().height);
    }, []);

    useEffect(() => { previous.current = value; }, [value]);

    if (reduceMotion) return <span>{value}</span>;

    return (
        <span ref={containerRef} className="relative inline-block overflow-hidden" style={{ height: height ?? '1em' }} aria-hidden="true">
            <AnimatePresence initial={false} mode="popLayout">
                <motion.span
                    key={value}
                    className="inline-block"
                    initial={{ y: direction * (height ?? 24), opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: direction * -(height ?? 24), opacity: 0 }}
                    transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1] }}
                >
                    {value}
                </motion.span>
            </AnimatePresence>
        </span>
    );
}
