package online.meetzo.app.di

import android.content.Context
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.*
import javax.inject.Singleton

/**
 * Hilt module providing network-related dependencies and all Retrofit services.
 */
@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun provideApiClient(@ApplicationContext context: Context): ApiClient {
        return ApiClient.getInstance(context)
    }

    @Provides @Singleton fun provideAuthApiService(apiClient: ApiClient): AuthApiService = apiClient.authApi()
    @Provides @Singleton fun provideUserApiService(apiClient: ApiClient): UserApiService = apiClient.userApi()
    @Provides @Singleton fun provideMatchApiService(apiClient: ApiClient): MatchApiService = apiClient.matchApi()
    @Provides @Singleton fun provideChatApiService(apiClient: ApiClient): ChatApiService = apiClient.chatApi()
    @Provides @Singleton fun provideMomentsApiService(apiClient: ApiClient): MomentsApiService = apiClient.momentsApi()
    @Provides @Singleton fun provideEventsApiService(apiClient: ApiClient): EventsApiService = apiClient.eventsApi()
    @Provides @Singleton fun provideGiftsApiService(apiClient: ApiClient): GiftsApiService = apiClient.giftsApi()
    @Provides @Singleton fun provideAiApiService(apiClient: ApiClient): AiApiService = apiClient.aiApi()
    @Provides @Singleton fun provideCommunityApiService(apiClient: ApiClient): CommunityApiService = apiClient.communityApi()
    @Provides @Singleton fun provideMentorshipApiService(apiClient: ApiClient): MentorshipApiService = apiClient.mentorshipApi()
    @Provides @Singleton fun provideGamificationApiService(apiClient: ApiClient): GamificationApiService = apiClient.gamificationApi()
    @Provides @Singleton fun provideNotificationsApiService(apiClient: ApiClient): NotificationsApiService = apiClient.notificationsApi()
    @Provides @Singleton fun provideSettingsApiService(apiClient: ApiClient): SettingsApiService = apiClient.settingsApi()
    @Provides @Singleton fun provideBillingApiService(apiClient: ApiClient): BillingApiService = apiClient.billingApi()
    @Provides @Singleton fun provideActivityApiService(apiClient: ApiClient): ActivityApiService = apiClient.activityApi()
    @Provides @Singleton fun provideCoupleSpaceApiService(apiClient: ApiClient): CoupleSpaceApiService = apiClient.coupleSpaceApi()
    @Provides @Singleton fun provideMeetupConciergeApiService(apiClient: ApiClient): MeetupConciergeApiService = apiClient.meetupConciergeApi()
    @Provides @Singleton fun provideRelationshipApiService(apiClient: ApiClient): RelationshipApiService = apiClient.relationshipApi()
    @Provides @Singleton fun provideMatchQuestionsApiService(apiClient: ApiClient): MatchQuestionsApiService = apiClient.matchQuestionsApi()
    @Provides @Singleton fun provideMarketplaceApiService(apiClient: ApiClient): MarketplaceApiService = apiClient.marketplaceApi()
    @Provides @Singleton fun provideSafetyApiService(apiClient: ApiClient): SafetyApiService = apiClient.safetyApi()
    @Provides @Singleton fun provideWellnessApiService(apiClient: ApiClient): WellnessApiService = apiClient.wellnessApi()
    @Provides @Singleton fun provideAdminApiService(apiClient: ApiClient): AdminApiService = apiClient.adminApi()
    @Provides @Singleton fun provideAiCoachApiService(apiClient: ApiClient): AiCoachApiService = apiClient.aiCoachApi()
    @Provides @Singleton fun provideVirtualEventsApiService(apiClient: ApiClient): VirtualEventsApiService = apiClient.virtualEventsApi()
    @Provides @Singleton fun provideSocialProofApiService(apiClient: ApiClient): SocialProofApiService = apiClient.socialProofApi()
    @Provides @Singleton fun provideVirtualEconomyApiService(apiClient: ApiClient): VirtualEconomyApiService = apiClient.virtualEconomyApi()
    @Provides @Singleton fun provideMobileApiService(apiClient: ApiClient): MobileApiService = apiClient.mobileApi()
}
