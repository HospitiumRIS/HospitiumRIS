'use client';

/**
 * /reviewer: home of the ethics committee accounts (Ethics Reviewer, Head of Ethics).
 *
 * #217 sends both account types here after sign-in. The dashboard and review workspace
 * (assigned reviews, board verdicts) are built in #219 on top of the assignments
 * from #218.
 */

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { Box, Card, CardContent, CircularProgress, Container, Stack, Typography } from '@mui/material';
import { Gavel as EthicsIcon, FactCheck as ReviewIcon, Inbox as InboxIcon } from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { useAuth } from '@/components/AuthProvider';
import { accountTypeLabel, dashboardRouteFor, isEthicsAccountType } from '@/lib/account-types';

export default function ReviewerHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!isEthicsAccountType(user.accountType)) {
      router.replace(dashboardRouteFor(user.accountType));
    }
  }, [isLoading, user, router]);

  if (isLoading || !user || !isEthicsAccountType(user.accountType)) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  const isChair = user.accountType === 'ETHICS_CHAIR';
  const institutionName = user.secondaryInstitution?.name || user.institution?.name || user.primaryInstitution || '';

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f8f9fa' }}>
      <PageHeader
        title={t('reviewer.page_title', 'Ethics reviews')}
        description={
          isChair
            ? t('reviewer.chair_description', 'Ethics protocols of your institution, reviewer assignments and Ethics Board verdicts.')
            : t('reviewer.reviewer_description', 'Ethics protocols assigned to you for review.')
        }
        icon={<EthicsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: t('reviewer.breadcrumb_home', 'Home'), path: '/reviewer' },
          { label: t('reviewer.breadcrumb_reviews', 'Ethics reviews') },
        ]}
        gradient="linear-gradient(135deg, #8b6cbc 0%, #a084d1 50%, #b794f4 100%)"
      />

      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <Card variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent>
              <Stack direction="row" spacing={2} alignItems="center">
                <ReviewIcon sx={{ color: '#8b6cbc', fontSize: 32 }} />
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {[user.givenName, user.familyName].filter(Boolean).join(' ')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {accountTypeLabel(user.accountType)}
                    {institutionName ? ` · ${institutionName}` : ''}
                  </Typography>
                </Box>
              </Stack>
            </CardContent>
          </Card>

          <Card variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent sx={{ textAlign: 'center', py: 6 }}>
              <InboxIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                {t('reviewer.empty_title', 'No reviews assigned yet')}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 520, mx: 'auto', mt: 1 }}>
                {isChair
                  ? t('reviewer.chair_empty', 'When the research office screens a protocol, you can assign Ethics Reviewers to it and record the Ethics Board verdict here.')
                  : t('reviewer.reviewer_empty', 'When the research office or the Head of Ethics assigns you a protocol, it will appear here for your review.')}
              </Typography>
            </CardContent>
          </Card>
        </Stack>
      </Container>
    </Box>
  );
}
