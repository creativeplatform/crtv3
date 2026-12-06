"use client";

import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ExternalLink } from "lucide-react";
import Link from "next/link";

interface NewsletterModalProps {
    isOpen: boolean;
    onClose: () => void;
    postUrl: string;
    title: string;
    excerpt?: string;
}

export function NewsletterModal({
    isOpen,
    onClose,
    postUrl,
    title,
    excerpt,
}: NewsletterModalProps) {
    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
                <DialogHeader className="text-left">
                    <DialogTitle className="break-words pr-8 leading-snug">{title}</DialogTitle>
                    <DialogDescription className={excerpt ? "whitespace-pre-line break-words leading-relaxed" : "sr-only"}>
                        {excerpt || "Open the full article on Dear Creative in a new tab."}
                    </DialogDescription>
                </DialogHeader>
                <DialogFooter>
                    <Button asChild>
                        <Link href={postUrl} target="_blank" rel="noopener noreferrer">
                            Read on Dear Creative
                            <ExternalLink aria-hidden="true" className="size-4" />
                            <span className="sr-only"> (opens in a new tab)</span>
                        </Link>
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
